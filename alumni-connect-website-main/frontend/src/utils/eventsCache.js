const CACHE_PREFIX = 'alumnex_ec_v1:';
const memoryFallback = new Map();

export const getCachedSnapshotEntry = (key, maxAgeMs = 24 * 60 * 60 * 1000) => {
  const fullKey = `${CACHE_PREFIX}${key}`;
  try {
    const mem = memoryFallback.get(fullKey);
    if (mem && (!maxAgeMs || Date.now() - mem.updatedAt <= maxAgeMs)) {
      return { data: mem.data, updatedAt: mem.updatedAt || 0 };
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(fullKey);
      if (!raw) return undefined;
      const parsed = JSON.parse(raw);
      if (parsed && (!maxAgeMs || Date.now() - parsed.updatedAt <= maxAgeMs)) {
        memoryFallback.set(fullKey, parsed);
        return { data: parsed.data, updatedAt: parsed.updatedAt || 0 };
      }
    }
  } catch (e) {
    // Ignore storage read errors in restricted/private environments
  }
  return undefined;
};

export const getCachedSnapshot = (key, maxAgeMs = 24 * 60 * 60 * 1000) => {
  return getCachedSnapshotEntry(key, maxAgeMs)?.data;
};

export const setCachedSnapshot = (key, data) => {
  const fullKey = `${CACHE_PREFIX}${key}`;
  const entry = { updatedAt: Date.now(), data };
  memoryFallback.set(fullKey, entry);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(fullKey, JSON.stringify(entry));
    }
  } catch (e) {
    // Ignore storage quota errors
  }
};

export const removeCachedSnapshot = (key) => {
  const fullKey = `${CACHE_PREFIX}${key}`;
  memoryFallback.delete(fullKey);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(fullKey);
    }
  } catch (e) {}
};

export const getUserCacheKey = (user, suffix) => {
  const uid = user?._id || user?.id || 'anon';
  return `${suffix}:${uid}`;
};
