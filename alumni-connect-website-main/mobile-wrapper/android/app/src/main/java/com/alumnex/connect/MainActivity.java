package com.alumnex.connect;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final int REQ_CALL_PERMISSIONS = 4102;
    private boolean jsBridgeRegistered = false;
    private AudioFocusRequest audioFocusRequest = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdatePlugin.class);
        registerPlugin(FileDownloadPlugin.class);
        super.onCreate(savedInstanceState);
        requestCallPermissionsIfNeeded();
    }

    @Override
    public void onStart() {
        super.onStart();
        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView webView = this.bridge.getWebView();
            webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            if (!jsBridgeRegistered) {
                webView.addJavascriptInterface(new CallAudioWakeBridge(), "AlumnexAndroidCall");
                jsBridgeRegistered = true;
            }
        }
    }

    private void requestCallPermissionsIfNeeded() {
        List<String> needed = new ArrayList<>();
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.CAMERA);
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.RECORD_AUDIO);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.BLUETOOTH_CONNECT);
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), REQ_CALL_PERMISSIONS);
        }
    }

    @SuppressWarnings("deprecation")
    private void requestVoiceAudioFocus(AudioManager audioManager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest == null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build();
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setWillPauseWhenDucked(false)
                    .build();
            }
            audioManager.requestAudioFocus(audioFocusRequest);
        } else {
            audioManager.requestAudioFocus(null, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
        }
    }

    @SuppressWarnings("deprecation")
    private void abandonVoiceAudioFocus(AudioManager audioManager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            }
        } else {
            audioManager.abandonAudioFocus(null);
        }
    }

    @SuppressWarnings("deprecation")
    private void applyCommunicationDevice(AudioManager audioManager, boolean speakerOn) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            int preferredType = speakerOn
                ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;
            AudioDeviceInfo targetDevice = null;
            List<AudioDeviceInfo> devices = audioManager.getAvailableCommunicationDevices();
            // Prefer connected Bluetooth or wired headset when speakerphone is off
            if (!speakerOn) {
                for (AudioDeviceInfo device : devices) {
                    int type = device.getType();
                    if (type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                        type == AudioDeviceInfo.TYPE_BLE_HEADSET ||
                        type == AudioDeviceInfo.TYPE_WIRED_HEADSET ||
                        type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES ||
                        type == AudioDeviceInfo.TYPE_USB_HEADSET) {
                        targetDevice = device;
                        break;
                    }
                }
            }
            if (targetDevice == null) {
                for (AudioDeviceInfo device : devices) {
                    if (device.getType() == preferredType) {
                        targetDevice = device;
                        break;
                    }
                }
            }
            if (targetDevice != null) {
                audioManager.setCommunicationDevice(targetDevice);
            } else {
                audioManager.clearCommunicationDevice();
            }
        } else {
            audioManager.setSpeakerphoneOn(speakerOn);
        }
    }

    @SuppressWarnings("deprecation")
    private void applyInCallHardwareState(final boolean inCall, final boolean speakerOn) {
        runOnUiThread(() -> {
            if (inCall) {
                getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }

            AudioManager audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null) {
                if (inCall) {
                    requestVoiceAudioFocus(audioManager);
                    audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                    applyCommunicationDevice(audioManager, speakerOn);
                } else {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        audioManager.clearCommunicationDevice();
                    } else {
                        audioManager.setSpeakerphoneOn(false);
                    }
                    audioManager.setMode(AudioManager.MODE_NORMAL);
                    abandonVoiceAudioFocus(audioManager);
                }
            }
        });
    }

    @Override
    public void onDestroy() {
        applyInCallHardwareState(false, false);
        super.onDestroy();
    }

    public class CallAudioWakeBridge {
        @JavascriptInterface
        public void setInCall(boolean inCall, boolean speakerOn) {
            applyInCallHardwareState(inCall, speakerOn);
        }

        @JavascriptInterface
        public boolean hasAudioPermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public boolean hasCameraPermission() {
            return ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                == PackageManager.PERMISSION_GRANTED;
        }

        @JavascriptInterface
        public void requestCallPermissions() {
            runOnUiThread(MainActivity.this::requestCallPermissionsIfNeeded);
        }
    }
}
