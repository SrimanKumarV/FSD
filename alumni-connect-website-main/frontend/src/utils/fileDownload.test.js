const mockSaveFile = jest.fn();
const mockShareFile = jest.fn();
const mockOpenFile = jest.fn();
let mockIsNative = false;
let mockPlatform = 'web';
let mockPluginAvailable = false;

jest.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => mockIsNative,
    getPlatform: () => mockPlatform,
    isPluginAvailable: (name) => (name === 'FileDownload' ? mockPluginAvailable : false),
  },
  registerPlugin: () => ({
    saveFile: (...args) => mockSaveFile(...args),
    shareFile: (...args) => mockShareFile(...args),
    openFile: (...args) => mockOpenFile(...args),
  }),
}));

import {
  sanitizeDownloadFilename,
  extractFilenameFromHeader,
  downloadJsonFile,
  downloadTextFile,
  shareDownloadedFile,
  openDownloadedFile
} from './fileDownload';

describe('fileDownload cross-platform utility', () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;
  const originalUA = navigator.userAgent;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockIsNative = false;
    mockPlatform = 'web';
    mockPluginAvailable = false;
    URL.createObjectURL = jest.fn(() => 'blob:mock-url-123');
    URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    Object.defineProperty(navigator, 'userAgent', { value: originalUA, configurable: true });
    delete navigator.share;
    delete navigator.canShare;
  });

  test('sanitizeDownloadFilename prevents path traversal, preserves Unicode/Tamil, and enforces required extension', () => {
    expect(sanitizeDownloadFilename('../../evil:file?.json', 'default.json', '.json')).toBe('____evil_file_.json');
    expect(sanitizeDownloadFilename('alumnex-profile-export', 'default.json', '.json')).toBe('alumnex-profile-export.json');
    expect(sanitizeDownloadFilename('அறிக்கை', 'default.json', '.json')).toBe('அறிக்கை.json');
    expect(sanitizeDownloadFilename('   ', 'alumnex-activity-data.json', '.json')).toBe('alumnex-activity-data.json');
    const longName = sanitizeDownloadFilename(`${'a'.repeat(160)}.json`, 'fallback.json', '.json');
    expect(longName.length).toBeLessThanOrEqual(120);
    expect(longName.endsWith('.json')).toBe(true);
  });

  test('extractFilenameFromHeader handles standard and RFC 5987 UTF-8 Content-Disposition headers', () => {
    expect(extractFilenameFromHeader('attachment; filename="alumnex-activity-data.json"')).toBe('alumnex-activity-data.json');
    expect(extractFilenameFromHeader("attachment; filename*=UTF-8''alumnex-%E0%AE%85%E0%AE%B1%E0%AE%BF%E0%AE%95%E0%AF%8D%E0%AE%95%E0%AF%88.json")).toBe('alumnex-அறிக்கை.json');
    expect(extractFilenameFromHeader(null)).toBeNull();
  });

  test('browser download creates UTF-8 application/json Blob with pretty-printed Tamil/Unicode and defers URL revocation', async () => {
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const payload = { user: 'தமிழ் மாணவர் 🚀', goals: ['Java', 'Projects'], count: 42 };

    const result = await downloadJsonFile(payload, 'alumnex-profile-export');
    expect(result.saved).toBe(true);
    expect(result.method).toBe('browser-blob');
    expect(result.filename).toBe('alumnex-profile-export.json');
    expect(result.mimeType).toBe('application/json');

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    const blobArg = URL.createObjectURL.mock.calls[0][0];
    expect(blobArg).toBeInstanceOf(Blob);
    expect(blobArg.type).toContain('application/json');
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Deferred revoke keeps mobile downloads alive until after click returns
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1600);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url-123');
    clickSpy.mockRestore();
  });

  test('Android Capacitor uses native FileDownloadPlugin with intact UTF-8/Tamil JSON and supports open/share', async () => {
    mockIsNative = true;
    mockPlatform = 'android';
    mockPluginAvailable = true;
    mockSaveFile.mockResolvedValueOnce({
      saved: true,
      method: 'mediastore-downloads',
      uri: 'content://media/external/downloads/42',
      filename: 'alumnex-activity-data.json',
      mimeType: 'application/json',
      displayPath: 'Downloads/alumnex-activity-data.json',
      byteSize: 120,
      canShare: true,
      canOpen: true,
    });
    mockShareFile.mockResolvedValueOnce({ shared: true });
    mockOpenFile.mockResolvedValueOnce({ opened: true });

    const data = { greeting: 'வணக்கம்', security: '2FA Enabled ✅' };
    const saved = await downloadJsonFile(data, 'alumnex-activity-data.json');

    expect(mockSaveFile).toHaveBeenCalledTimes(1);
    const callArg = mockSaveFile.mock.calls[0][0];
    expect(callArg.filename).toBe('alumnex-activity-data.json');
    expect(callArg.mimeType).toBe('application/json');
    expect(JSON.parse(callArg.content)).toEqual(data);
    expect(saved.method).toBe('mediastore-downloads');
    expect(saved.displayPath).toBe('Downloads/alumnex-activity-data.json');

    await shareDownloadedFile(saved);
    expect(mockShareFile).toHaveBeenCalledWith(expect.objectContaining({ uri: saved.uri }));

    await openDownloadedFile(saved);
    expect(mockOpenFile).toHaveBeenCalledWith(expect.objectContaining({ uri: saved.uri }));
  });

  test('never fakes success when Android native plugin fails or when older WebView lacks native bridge', async () => {
    mockIsNative = true;
    mockPlatform = 'android';
    mockPluginAvailable = true;
    mockSaveFile.mockResolvedValueOnce({ saved: false, message: 'Storage full' });
    await expect(downloadJsonFile({ ok: true }, 'alumnex-security-report.json')).rejects.toThrow('Storage full');

    // Older APK / Android WebView without plugin and without Web Share API
    mockIsNative = false;
    mockPluginAvailable = false;
    Object.defineProperty(navigator, 'userAgent', {
      value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
      configurable: true,
    });
    await expect(downloadJsonFile({ ok: true }, 'alumnex-profile-export.json')).rejects.toMatchObject({
      code: 'NATIVE_BRIDGE_UNAVAILABLE',
    });
  });

  test('rejects invalid JSON strings and oversized text payloads cleanly', async () => {
    await expect(downloadJsonFile('{not-valid-json', 'bad.json')).rejects.toThrow(/valid JSON/i);
    await expect(
      downloadTextFile({ content: 'a'.repeat(25 * 1024 * 1024 + 10), filename: 'huge.json', mimeType: 'application/json' })
    ).rejects.toThrow(/too large/i);
  });
});
