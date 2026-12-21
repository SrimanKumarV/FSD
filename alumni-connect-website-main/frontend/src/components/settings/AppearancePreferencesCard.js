import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Sparkles,
  Palette,
  Sliders,
  Layers,
  RotateCcw,
  Sun,
  Moon,
  Wand2
} from 'lucide-react';
import {
  useTheme,
  CLASSIC_THEMES,
  PREMIUM_THEMES
} from '../../contexts/ThemeContext';
import { useProfile } from '../../contexts/ProfileContext';
import { useAuth } from '../../contexts/AuthContext';
import notify from '../../utils/notify';

/**
 * Live Miniature UI Preview rendered using a theme's exact 6-colour palette:
 * swatches = [bg, surface, elevated, secondaryAccent, primaryAccent, lightHighlight]
 */
const MiniThemePreview = ({ swatches, isLight = false }) => {
  const [bg, surface, elevated, secondary, primary, highlight] = swatches;
  const inkMuted = isLight ? 'rgba(28, 28, 30, 0.5)' : primary;
  const inkStrong = isLight ? '#1C1C1E' : highlight;

  return (
    <div
      className="relative w-full h-32 rounded-xl overflow-hidden border p-2.5 flex gap-2 select-none"
      style={{
        backgroundColor: bg,
        borderColor: isLight ? 'rgba(0,0,0,0.08)' : `${primary}33`,
      }}
    >
      {/* Subtle Ambient Accent Corner Glow */}
      <div
        className="absolute -top-6 -right-6 w-24 h-24 rounded-full blur-xl pointer-events-none opacity-45"
        style={{ background: secondary }}
      />

      {/* Mini Sidebar */}
      <div
        className="w-11 rounded-lg p-1.5 flex flex-col justify-between flex-shrink-0 border"
        style={{
          backgroundColor: surface,
          borderColor: isLight ? 'rgba(0,0,0,0.06)' : `${primary}24`,
        }}
      >
        <div className="space-y-1.5">
          <div className="w-4 h-4 rounded-md mx-auto" style={{ background: primary }} />
          <div className="h-1.5 w-full rounded-full" style={{ background: elevated }} />
          <div className="h-1.5 w-3/4 rounded-full opacity-60" style={{ background: secondary }} />
          <div className="h-1.5 w-4/5 rounded-full opacity-60" style={{ background: secondary }} />
        </div>
        <div className="w-4 h-4 rounded-full mx-auto opacity-85" style={{ background: highlight }} />
      </div>

      {/* Mini Main Canvas */}
      <div className="flex-1 min-w-0 flex flex-col gap-1.5 relative z-10">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="h-2 w-16 rounded-full" style={{ background: inkStrong }} />
          <div
            className="h-3.5 px-2 rounded-full flex items-center"
            style={{ background: secondary }}
          >
            <div className="h-1 w-5 rounded-full" style={{ background: '#FFFFFF' }} />
          </div>
        </div>

        {/* Stat Tiles Row */}
        <div className="grid grid-cols-3 gap-1.5">
          {[primary, secondary, elevated].map((barColor, idx) => (
            <div
              key={idx}
              className="rounded-lg p-1.5 border"
              style={{
                backgroundColor: surface,
                borderColor: isLight ? 'rgba(0,0,0,0.06)' : `${primary}22`,
              }}
            >
              <div className="h-1 w-5 rounded-full mb-1 opacity-75" style={{ background: inkMuted }} />
              <div className="h-2 w-7 rounded-full" style={{ background: barColor }} />
            </div>
          ))}
        </div>

        {/* Activity Card + Mini Chart Bars */}
        <div
          className="flex-1 rounded-lg p-1.5 border flex items-end justify-between gap-1"
          style={{
            backgroundColor: surface,
            borderColor: isLight ? 'rgba(0,0,0,0.06)' : `${primary}22`,
          }}
        >
          <div className="space-y-1 self-center flex-1">
            <div className="h-1.5 w-14 rounded-full" style={{ background: inkStrong }} />
            <div className="h-1 w-10 rounded-full opacity-70" style={{ background: inkMuted }} />
          </div>
          <div className="flex items-end gap-0.5 h-6">
            {[45, 78, 56, 95, 70].map((h, i) => (
              <span
                key={i}
                className="w-1.5 rounded-t-sm"
                style={{
                  height: `${h}%`,
                  background: i === 3 ? highlight : primary,
                  opacity: i === 3 ? 1 : 0.72,
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export const AppearancePreferencesCard = ({ onOpenStitchModal }) => {
  const {
    theme,
    changeTheme,
    animationIntensity,
    setAnimationIntensity,
    interfaceDensity,
    setInterfaceDensity,
    ambientEffects,
    setAmbientEffects,
    resetAppearanceSettings,
  } = useTheme();
  const { user } = useAuth();
  const { updateProfile } = useProfile();
  const [savingThemeId, setSavingThemeId] = useState(null);

  const persistAppearance = async (nextPartial) => {
    if (!user?._id || typeof updateProfile !== 'function') return;
    try {
      await updateProfile(
        {
          appearancePreferences: {
            theme,
            animationIntensity,
            interfaceDensity,
            ambientEffects,
            ...nextPartial,
          },
        },
        null,
        { silent: true }
      );
    } catch {
      // Local storage remains persisted cleanly as fallback
    }
  };

  const handleSelectTheme = async (themeObj) => {
    if (themeObj.isPreviewOnly && onOpenStitchModal) {
      onOpenStitchModal();
      return;
    }
    setSavingThemeId(themeObj.id);
    changeTheme(themeObj.id);
    notify.success(`${themeObj.name} theme applied.`);
    await persistAppearance({ theme: themeObj.id });
    setSavingThemeId(null);
  };

  const handleMotionChange = async (mode) => {
    setAnimationIntensity(mode);
    notify.success(`Animation intensity set to ${mode}.`);
    await persistAppearance({ animationIntensity: mode });
  };

  const handleDensityChange = async (density) => {
    setInterfaceDensity(density);
    notify.success(`Interface density set to ${density}.`);
    await persistAppearance({ interfaceDensity: density });
  };

  const handleAmbientToggle = async () => {
    const next = !ambientEffects;
    setAmbientEffects(next);
    notify.success(`Ambient visual effects ${next ? 'enabled' : 'disabled'}.`);
    await persistAppearance({ ambientEffects: next });
  };

  const handleReset = async () => {
    const defaults = resetAppearanceSettings();
    notify.success('Appearance settings restored to default.');
    await persistAppearance(defaults);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Palette className="w-5 h-5 text-primary-500" />
            <span>Theme &amp; Preferences</span>
          </h3>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
            Choose from the classic Default themes or five signature architectural palettes. Changes apply across the entire platform immediately.
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors self-start sm:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset Appearance
        </button>
      </div>

      {/* Classic Default Light / Default Dark / Stitch Section (Preserved) */}
      <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-800/50 rounded-2xl border border-gray-200/60 dark:border-gray-700/60">
        <div className="flex items-center justify-between mb-3.5">
          <div>
            <p className="text-sm font-semibold text-gray-900 dark:text-white">Default System Themes</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">Original light, dark, and Stitch workspace modes</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 w-full">
          {CLASSIC_THEMES.map((item) => {
            const isSelected = theme === item.id;
            const isLightCard = item.id === 'designcode-light';
            const isStitchCard = item.id === 'stitch';
            return (
              <motion.button
                key={item.id}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.985 }}
                onClick={() => handleSelectTheme(item)}
                className={`p-3.5 rounded-xl border flex flex-col items-center justify-center space-y-2 transition-all relative text-center ${
                  isSelected
                    ? isStitchCard
                      ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20 ring-2 ring-amber-500/30'
                      : 'border-[#7B61FF] bg-purple-50 dark:bg-purple-900/20 ring-2 ring-[#7B61FF]/30'
                    : 'border-gray-200 dark:border-gray-700 bg-white/70 dark:bg-gray-900/40 hover:bg-gray-100/70 dark:hover:bg-gray-800/60'
                }`}
              >
                <div
                  className="w-7 h-7 rounded-full shadow-sm flex items-center justify-center"
                  style={{
                    background: isLightCard
                      ? 'linear-gradient(135deg, #7B61FF, #C9E4FF)'
                      : isStitchCard
                        ? 'linear-gradient(135deg, #F59E0B, #EC4899, #8B5CF6)'
                        : 'linear-gradient(135deg, #2D1B69, #7B61FF)',
                  }}
                >
                  {isLightCard && <Sun className="w-3.5 h-3.5 text-white" />}
                  {!isLightCard && !isStitchCard && <Moon className="w-3.5 h-3.5 text-white" />}
                  {isStitchCard && <Sparkles className="w-3.5 h-3.5 text-white" />}
                </div>
                <span className="text-xs font-semibold text-gray-900 dark:text-white">{item.name}</span>
                {isStitchCard ? (
                  <span
                    className="absolute -top-1.5 -right-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full text-white"
                    style={{ background: 'linear-gradient(135deg,#f59e0b,#ec4899)' }}
                  >
                    SOON
                  </span>
                ) : (
                  <span className="absolute -top-1.5 -right-1.5 text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-[#7B61FF] text-white">
                    {isSelected ? '✓' : '★'}
                  </span>
                )}
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Five Signature Global Themes */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Wand2 className="w-4 h-4 text-primary-500" />
              <span>Signature Studio Themes</span>
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              Five curated, token-driven visual worlds with live miniature workspace previews
            </p>
          </div>
          <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-primary-500/10 text-primary-600 dark:text-primary-300 border border-primary-500/20">
            5 Themes
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {PREMIUM_THEMES.map((item) => {
            const isSelected = theme === item.id;
            const [bg, surface, , secondary, primary, highlight] = item.swatches;

            return (
              <motion.button
                key={item.id}
                type="button"
                whileHover={{ y: -3, scale: 1.005 }}
                whileTap={{ scale: 0.99 }}
                transition={{ duration: 0.2 }}
                onClick={() => handleSelectTheme(item)}
                aria-pressed={isSelected}
                aria-label={`Select ${item.name} theme`}
                className={`group relative text-left rounded-2xl p-4 border transition-all duration-300 overflow-hidden ${
                  isSelected
                    ? 'ring-2 shadow-xl'
                    : 'hover:shadow-lg border-gray-200 dark:border-gray-700/70 bg-white/75 dark:bg-gray-900/50'
                }`}
                style={
                  isSelected
                    ? {
                        backgroundColor: surface,
                        borderColor: primary,
                        boxShadow: `0 16px 36px -12px ${bg}, 0 0 0 2px ${primary}`,
                      }
                    : undefined
                }
              >
                {/* Hover ambient illumination */}
                <div
                  className="absolute -inset-px rounded-2xl opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none"
                  style={{
                    background: `radial-gradient(circle at 90% 10%, ${primary}1F, transparent 60%)`,
                  }}
                />

                <div className="relative z-10 space-y-3.5">
                  {/* Top Header Row: Number, Name, Active Indicator */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span
                          className="text-[10px] font-extrabold tracking-widest px-2 py-0.5 rounded-md border tabular-nums"
                          style={{
                            backgroundColor: `${secondary}38`,
                            borderColor: `${primary}44`,
                            color: isSelected ? highlight : undefined,
                          }}
                        >
                          THEME {item.number}
                        </span>
                        <span
                          className={`text-sm sm:text-base font-bold truncate ${
                            isSelected ? '' : 'text-gray-900 dark:text-white'
                          }`}
                          style={isSelected ? { color: highlight } : undefined}
                        >
                          {item.name}
                        </span>
                      </div>
                      <p
                        className={`text-xs font-medium ${
                          isSelected ? '' : 'text-gray-600 dark:text-gray-300'
                        }`}
                        style={isSelected ? { color: primary } : undefined}
                      >
                        {item.personality}
                      </p>
                    </div>

                    <div
                      className={`w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0 border transition-all ${
                        isSelected
                          ? 'scale-105'
                          : 'border-gray-300 dark:border-gray-600 text-transparent group-hover:border-primary-400'
                      }`}
                      style={
                        isSelected
                          ? {
                              backgroundColor: primary,
                              borderColor: highlight,
                              color: bg,
                            }
                          : undefined
                      }
                    >
                      <Check className="w-4 h-4 stroke-[2.5]" />
                    </div>
                  </div>

                  {/* Live Miniature UI Preview */}
                  <MiniThemePreview swatches={item.swatches} />

                  {/* Bottom Row: 6 Hex Swatches & Active State */}
                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-1.5" aria-label={`${item.name} color swatches`}>
                      {item.swatches.map((hex) => (
                        <span
                          key={hex}
                          title={hex}
                          className="w-5 h-5 rounded-full border shadow-sm transition-transform group-hover:scale-105"
                          style={{
                            backgroundColor: hex,
                            borderColor: isSelected ? `${highlight}55` : 'rgba(148,163,184,0.35)',
                          }}
                        />
                      ))}
                    </div>

                    <span
                      className={`text-[11px] font-bold tracking-wide ${
                        isSelected ? '' : 'text-gray-500 dark:text-gray-400'
                      }`}
                      style={isSelected ? { color: highlight } : undefined}
                    >
                      {savingThemeId === item.id ? 'Saving...' : isSelected ? 'Active Theme' : 'Click to Apply'}
                    </span>
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Motion, Density & Ambient Controls */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Animation Intensity */}
        <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-800/50 rounded-2xl border border-gray-200/60 dark:border-gray-700/60 space-y-3">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-primary-500" />
            <div>
              <p className="text-sm font-semibold text-gray-900 dark:text-white">Animation Intensity</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">Tune transitions, micro-interactions, and route motion</p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'reduced', label: 'Reduced' },
              { id: 'standard', label: 'Standard' },
              { id: 'enhanced', label: 'Enhanced' },
            ].map((opt) => {
              const active = animationIntensity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleMotionChange(opt.id)}
                  className={`py-2 px-2.5 rounded-xl text-xs font-semibold border transition-all ${
                    active
                      ? 'bg-primary-600 text-white border-primary-600 shadow-sm'
                      : 'bg-white/70 dark:bg-gray-900/40 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Interface Density & Ambient Effects */}
        <div className="p-4 sm:p-5 bg-gray-50 dark:bg-gray-800/50 rounded-2xl border border-gray-200/60 dark:border-gray-700/60 space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary-500" />
              <p className="text-sm font-semibold text-gray-900 dark:text-white">Interface Density</p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'comfortable', label: 'Comfortable' },
                { id: 'compact', label: 'Compact' },
              ].map((opt) => {
                const active = interfaceDensity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleDensityChange(opt.id)}
                    className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all ${
                      active
                        ? 'bg-primary-600 text-white border-primary-600 shadow-sm'
                        : 'bg-white/70 dark:bg-gray-900/40 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-3 border-t border-gray-200/60 dark:border-gray-700/60 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-gray-900 dark:text-white">Ambient Visual Effects</p>
              <p className="text-xs text-gray-500 dark:text-gray-400">Soft atmospheric glows and layered gradients</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={ambientEffects}
              aria-label="Enable ambient visual effects"
              onClick={handleAmbientToggle}
              className={`relative inline-flex h-6 w-11 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-primary-500 ${
                ambientEffects ? 'bg-primary-600' : 'bg-gray-300 dark:bg-gray-600'
              }`}
            >
              <span
                className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition duration-200 ${
                  ambientEffects ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AppearancePreferencesCard;
