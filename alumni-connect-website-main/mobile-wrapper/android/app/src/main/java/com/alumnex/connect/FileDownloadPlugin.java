package com.alumnex.connect;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Native Android Scoped-Storage download, open, and share plugin.
 * - API 29+ (Android 10–16): writes directly to MediaStore.Downloads with zero storage permissions.
 * - API 24–28 (Android 7–9): writes to app-specific external Downloads dir exposed via FileProvider.
 * - Preserves full UTF-8 encoding (Unicode, Tamil, emojis) without corruption.
 */
@CapacitorPlugin(name = "FileDownload")
public class FileDownloadPlugin extends Plugin {
    private static final int MAX_PAYLOAD_BYTES = 25 * 1024 * 1024; // 25 MB safety ceiling
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    private String sanitizeFilename(String rawName, String mimeType) {
        String fallbackExt = "application/json".equalsIgnoreCase(mimeType) ? ".json" : ".txt";
        String candidate = rawName == null ? "" : rawName.trim();
        // Strip any directory traversal or filesystem-hostile characters
        candidate = candidate.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
        while (candidate.contains("..")) {
            candidate = candidate.replace("..", "_");
        }
        candidate = candidate.replaceAll("^\\.+", "").trim();
        if (candidate.isEmpty()) {
            candidate = "alumnex-export" + fallbackExt;
        }
        if (candidate.length() > 120) {
            int dot = candidate.lastIndexOf('.');
            if (dot > 0 && dot >= candidate.length() - 10) {
                String ext = candidate.substring(dot);
                candidate = candidate.substring(0, 120 - ext.length()) + ext;
            } else {
                candidate = candidate.substring(0, 120);
            }
        }
        return candidate;
    }

    private String normalizeMimeType(String rawMime, String filename) {
        String mime = rawMime == null ? "" : rawMime.trim().split(";")[0].trim();
        if (!mime.isEmpty()) {
            return mime;
        }
        String lower = filename.toLowerCase();
        if (lower.endsWith(".json")) return "application/json";
        if (lower.endsWith(".csv")) return "text/csv";
        if (lower.endsWith(".pdf")) return "application/pdf";
        if (lower.endsWith(".txt")) return "text/plain";
        return "application/octet-stream";
    }

    private byte[] extractBytes(PluginCall call) {
        String base64 = call.getString("base64");
        if (base64 != null && !base64.isEmpty()) {
            return Base64.decode(base64, Base64.DEFAULT);
        }
        String content = call.getString("content", "");
        return content.getBytes(StandardCharsets.UTF_8);
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        final String mimeType = normalizeMimeType(call.getString("mimeType"), call.getString("filename", ""));
        final String safeName = sanitizeFilename(call.getString("filename"), mimeType);

        final byte[] bytes;
        try {
            bytes = extractBytes(call);
        } catch (IllegalArgumentException e) {
            call.reject("Invalid file encoding provided.");
            return;
        }

        if (bytes.length > MAX_PAYLOAD_BYTES) {
            call.reject("File is too large to save on device (max 25 MB).");
            return;
        }

        executor.execute(() -> {
            Context context = getContext();
            if (context == null) {
                call.reject("Android context unavailable.");
                return;
            }

            try {
                Uri savedUri;
                String displayPath;
                String method;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = context.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                    values.put(MediaStore.Downloads.IS_PENDING, 1);

                    savedUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (savedUri == null) {
                        call.reject("Could not create file in Downloads folder.");
                        return;
                    }

                    try (OutputStream out = resolver.openOutputStream(savedUri)) {
                        if (out == null) {
                            resolver.delete(savedUri, null, null);
                            call.reject("Could not open output stream for Downloads file.");
                            return;
                        }
                        out.write(bytes);
                        out.flush();
                    } catch (Exception writeErr) {
                        resolver.delete(savedUri, null, null);
                        throw writeErr;
                    }

                    ContentValues publishValues = new ContentValues();
                    publishValues.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(savedUri, publishValues, null, null);

                    displayPath = "Downloads/" + safeName;
                    method = "mediastore-downloads";
                } else {
                    File downloadsDir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (downloadsDir == null) {
                        downloadsDir = new File(context.getFilesDir(), "exports");
                    }
                    if (!downloadsDir.exists() && !downloadsDir.mkdirs()) {
                        call.reject("Could not create app Downloads directory.");
                        return;
                    }

                    File outFile = new File(downloadsDir, safeName);
                    if (!outFile.getCanonicalPath().startsWith(downloadsDir.getCanonicalPath() + File.separator)) {
                        call.reject("Invalid destination filename.");
                        return;
                    }
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }

                    String authority = context.getPackageName() + ".fileprovider";
                    savedUri = FileProvider.getUriForFile(context, authority, outFile);
                    displayPath = outFile.getAbsolutePath();
                    method = "app-external-downloads";
                }

                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("method", method);
                result.put("uri", savedUri.toString());
                result.put("filename", safeName);
                result.put("mimeType", mimeType);
                result.put("displayPath", displayPath);
                result.put("byteSize", bytes.length);
                result.put("canShare", true);
                result.put("canOpen", true);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("Failed to save file on Android: " + (e.getMessage() != null ? e.getMessage() : "Storage error"), e);
            }
        });
    }

    @PluginMethod
    public void shareFile(PluginCall call) {
        final String uriStr = call.getString("uri");
        final String mimeType = normalizeMimeType(call.getString("mimeType"), call.getString("filename", ""));
        final String safeName = sanitizeFilename(call.getString("filename"), mimeType);
        final String title = call.getString("title", "Share " + safeName);

        executor.execute(() -> {
            Context context = getContext();
            if (context == null) {
                call.reject("Android context unavailable.");
                return;
            }
            try {
                Uri shareUri = null;
                if (uriStr != null && !uriStr.isEmpty()) {
                    shareUri = Uri.parse(uriStr);
                } else {
                    byte[] bytes = extractBytes(call);
                    if (bytes.length > MAX_PAYLOAD_BYTES) {
                        call.reject("File is too large to share on device (max 25 MB).");
                        return;
                    }
                    File exportDir = new File(context.getCacheDir(), "exports");
                    if (!exportDir.exists() && !exportDir.mkdirs()) {
                        call.reject("Could not prepare share cache directory.");
                        return;
                    }
                    File tmpFile = new File(exportDir, safeName);
                    if (!tmpFile.getCanonicalPath().startsWith(exportDir.getCanonicalPath() + File.separator)) {
                        call.reject("Invalid share filename.");
                        return;
                    }
                    try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    shareUri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", tmpFile);
                }

                final Uri finalUri = shareUri;
                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType(mimeType);
                shareIntent.putExtra(Intent.EXTRA_STREAM, finalUri);
                shareIntent.putExtra(Intent.EXTRA_SUBJECT, safeName);
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                Intent chooser = Intent.createChooser(shareIntent, title);
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

                android.app.Activity activity = getActivity();
                if (activity == null) {
                    call.reject("Android activity unavailable.");
                    return;
                }
                activity.runOnUiThread(() -> {
                    try {
                        context.startActivity(chooser);
                        JSObject ret = new JSObject();
                        ret.put("shared", true);
                        call.resolve(ret);
                    } catch (Exception launchErr) {
                        call.reject("Could not open share dialog: " + launchErr.getMessage());
                    }
                });
            } catch (Exception e) {
                call.reject("Failed to share file: " + (e.getMessage() != null ? e.getMessage() : "Share error"), e);
            }
        });
    }

    @PluginMethod
    public void openFile(PluginCall call) {
        final String uriStr = call.getString("uri");
        final String mimeType = normalizeMimeType(call.getString("mimeType"), call.getString("filename", ""));
        if (uriStr == null || uriStr.isEmpty()) {
            call.reject("File URI is required to open the file.");
            return;
        }
        Context context = getContext();
        if (context == null || getActivity() == null) {
            call.reject("Android activity unavailable.");
            return;
        }
        Uri fileUri = Uri.parse(uriStr);
        Intent viewIntent = new Intent(Intent.ACTION_VIEW);
        viewIntent.setDataAndType(fileUri, mimeType);
        viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

        getActivity().runOnUiThread(() -> {
            try {
                context.startActivity(viewIntent);
                JSObject ret = new JSObject();
                ret.put("opened", true);
                call.resolve(ret);
            } catch (ActivityNotFoundException noApp) {
                call.reject("No app installed to open " + mimeType + " files. Use Share instead.");
            } catch (Exception e) {
                call.reject("Could not open file: " + e.getMessage());
            }
        });
    }
}
