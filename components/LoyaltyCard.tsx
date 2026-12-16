import React, { Suspense, lazy, useState, useEffect } from 'react';
import { BackgroundDoodles } from './BackgroundDoodles';
import { StampSlot } from './StampSlot';
import { RewardModal } from './RewardModal';
import { QrCodeDisplay } from './ui/qr-code-display';
import { generateReward } from '../services/rewardService';
import { Template, Transaction } from '../types';
import { cn, resolveHexAndOpacity, hexToRgba } from '../lib/utils';
import {
  QrCode,
  Globe,
  MapPin,
  Instagram,
  Facebook,
  Youtube,
  Share2,
} from 'lucide-react';

const LottiePlayer = lazy(() => import('lottie-react'));

interface LoyaltyCardProps {
  template: Template;
  mode: 'preview' | 'active' | 'public';
  readOnly?: boolean;
  currentStamps?: number;
  onBack?: () => void;
  onCreate?: () => void;
  className?: string;
  customerName?: string;
  cardId?: string;
  qrValue?: string;
  googleMapsUrl?: string;
  mapsPrompt?: string;
  sizeVariant?: 'default' | 'compact';
  history?: Transaction[];
  isRedeemed?: boolean;
  onStampAddTap?: () => void;
  onStampRemoveTap?: () => void;
}

export const LoyaltyCard: React.FC<LoyaltyCardProps> = ({
  template,
  mode,
  readOnly = false,
  currentStamps,
  onBack,
  onCreate,
  className = "",
  customerName,
  cardId,
  qrValue,
  googleMapsUrl,
  mapsPrompt,
  sizeVariant = 'default',
  isRedeemed = false,
  onStampAddTap,
  onStampRemoveTap,
}) => {
  const [stamps, setStamps] = useState<number>(0);
  const [showReward, setShowReward] = useState<boolean>(false);
  const [loadingReward, setLoadingReward] = useState<boolean>(false);
  const [rewardData, setRewardData] = useState<{ code: string; message: string } | null>(null);
  const [giftAnimation, setGiftAnimation] = useState<object | null>(null);

  useEffect(() => {
    if (currentStamps !== undefined) {
      setStamps(currentStamps);
    } else {
      setStamps(0);
    }
    setShowReward(false);
    setRewardData(null);
  }, [template.id, template.totalStamps, currentStamps]);

  const { colors, icon: Icon, totalStamps, rewardName, showLogo } = template;

  const orderedSocial = [
    'tiktok',
    'youtube',
    'x',
    'instagram',
    'facebook',
    'website',
  ] as const;

  const socialMap = new Map<string, string>();
  if (template.social && typeof template.social === 'object') {
    for (const [rawKey, rawVal] of Object.entries(template.social)) {
      if (typeof rawVal === 'string' && rawVal.trim()) {
        socialMap.set(rawKey.toLowerCase().trim(), rawVal.trim());
      }
    }
  }

  const orderedEntries: Array<[string, string]> = [];
  for (const key of orderedSocial) {
    const val = socialMap.get(key);
    if (val) {
      orderedEntries.push([key, val]);
      socialMap.delete(key);
    }
  }
  for (const [key, val] of socialMap.entries()) {
    orderedEntries.push([key, val]);
  }

  const normalizeSocialUrl = (platform: string, value: string) => {
    const trimmed = value.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    const handle = trimmed.startsWith('@') ? trimmed.slice(1) : trimmed;
    switch (platform) {
      case 'instagram':
        return `https://instagram.com/${handle}`;
      case 'facebook':
        return `https://facebook.com/${handle}`;
      case 'tiktok':
        return `https://tiktok.com/@${handle}`;
      case 'x':
        return `https://x.com/${handle}`;
      case 'youtube':
        return `https://youtube.com/@${handle}`;
      case 'website':
        return trimmed.includes('.') ? `https://${handle}` : `https://${handle}`;
      default:
        return trimmed.startsWith('www.') ? `https://${trimmed}` : trimmed;
    }
  };

  const normalizeMapsUrl = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`;
  };

  const renderSocialIcon = (platform: string) => {
    switch (platform) {
      case 'instagram':
        return <Instagram size={16} width={16} height={16} strokeWidth={2} />;
      case 'facebook':
        return <Facebook size={16} width={16} height={16} strokeWidth={2} />;
      case 'youtube':
        return <Youtube size={16} width={16} height={16} strokeWidth={2} />;
      case 'website':
        return <Globe size={16} width={16} height={16} strokeWidth={2} />;
      case 'tiktok':
        return <Share2 size={16} width={16} height={16} strokeWidth={2} />;
      case 'x':
        return (
          <span className="text-xs font-black leading-none" aria-hidden="true">
            𝕏
          </span>
        );
      default:
        return <Globe size={16} width={16} height={16} strokeWidth={2} />;
    }
  };

  const bgHex = colors.background || '#ffffff';
  const bgIntensity = template.backgroundOpacity ?? 100;
  const overlayOpacity = bgIntensity / 100;

  const isCompleted = stamps >= totalStamps;
  const shouldShowRewardModal = mode !== 'preview';

  const textColor = resolveHexAndOpacity(colors.text, '#111111');
  const mutedColor = resolveHexAndOpacity(colors.muted, '#666666');
  const stampActiveColor = resolveHexAndOpacity(colors.stampActive, '#111111');
  const stampInactiveColor = resolveHexAndOpacity(colors.stampInactive, '#dddddd');
  const iconActiveColor = resolveHexAndOpacity(colors.iconActive, '#111111');
  const iconInactiveColor = resolveHexAndOpacity(colors.iconInactive, '#888888');

  useEffect(() => {
    if (!(isCompleted && !isRedeemed)) return;

    let cancelled = false;
    void import('../Gift Box Orange.json').then((module) => {
      if (!cancelled) {
        setGiftAnimation(module.default);
      }
    }).catch(() => {
      if (!cancelled) {
        setGiftAnimation(null);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isCompleted, isRedeemed]);

  const stampSizing = (() => {
    if (sizeVariant === 'compact' || totalStamps > 8) {
      return { sizeClassName: "w-9 h-9 sm:w-11 sm:h-11", iconSize: 16 };
    }
    return { sizeClassName: "w-10 h-10 sm:w-12 sm:h-12", iconSize: 18 };
  })();

  const handleStampClick = (index: number) => {
    if (readOnly && !onStampAddTap && !onStampRemoveTap) return;

    if (index === stamps) {
      if (readOnly && onStampAddTap) {
        onStampAddTap();
        return;
      }
      const newCount = stamps + 1;
      setStamps(newCount);
      if (newCount === totalStamps && shouldShowRewardModal) {
        triggerReward();
      }
    } else if (index < stamps) {
      if (readOnly && onStampRemoveTap) {
        onStampRemoveTap();
        return;
      }
      setStamps(index);
      setRewardData(null);
    }
  };

  const triggerReward = async () => {
    setShowReward(true);
    setLoadingReward(true);
    try {
      const data = await generateReward();
      setRewardData(data);
    } catch (e) {
      console.error(e);
      setRewardData({ code: "ERROR", message: "Failed to generate reward." });
    } finally {
      setLoadingReward(false);
    }
  };

  useEffect(() => {
    const shouldAutoShowReward = mode === 'public' || (mode === 'active' && readOnly);
    if (!shouldAutoShowReward) return;
    if (isRedeemed) {
      setShowReward(false);
      return;
    }
    if (isCompleted) {
      setShowReward(true);
      setLoadingReward(false);
      return;
    }
    setShowReward(false);
  }, [isCompleted, isRedeemed, mode, readOnly]);

  const resetCard = () => {
    if (readOnly) {
      setShowReward(false);
      return;
    }
    setStamps(0);
    setShowReward(false);
    setRewardData(null);
  };

  const displayName = customerName?.trim() || (mode === 'preview' ? 'Sample Member' : '');
  const shortCardCode = cardId ? cardId.slice(0, 8).toUpperCase() : '';
  const taglineText =
    template.tagline?.trim() ||
    `Collect ${totalStamps} stamps for a ${rewardName}`;
  const descriptionText = template.description?.trim() || '';

  const panelStyle = {
    backgroundColor: hexToRgba(stampInactiveColor.hex, 0.35),
    borderColor: hexToRgba(textColor.hex, 0.12),
  };

  const rawMapsValue = googleMapsUrl?.trim() || template.googleMapsUrl?.trim() || '';
  const resolvedMapsUrl = rawMapsValue ? normalizeMapsUrl(rawMapsValue) : '';
  const resolvedMapsPrompt = mapsPrompt?.trim() || template.mapsPrompt?.trim() || '';

  return (
    <div
      className={cn(
        "relative w-full h-full overflow-y-auto no-scrollbar font-sans select-none flex flex-col items-center",
        className
      )}
      style={{ backgroundColor: bgHex }}
    >
      {/* 1. Background Image Layer */}
      {template.backgroundImage && (
        <div
          className="fixed inset-0 z-0 bg-cover bg-center pointer-events-none"
          style={{ backgroundImage: `url(${template.backgroundImage})` }}
        />
      )}

      {/* 2. Color Overlay Layer */}
      <div
        className="fixed inset-0 z-0 pointer-events-none transition-opacity duration-300"
        style={{
          backgroundColor: bgHex,
          opacity: template.backgroundImage ? overlayOpacity : 1,
        }}
      />

      {/* Doodles */}
      {template.id === 'cookie-classic' && !template.backgroundImage && <BackgroundDoodles />}

      {/* Preview Mode Top Bar */}
      {mode === 'preview' && onBack && (
        <div className="w-full px-3 py-2 flex justify-between items-center z-50 bg-black/5 backdrop-blur-sm">
          <button
            onClick={onBack}
            className="text-xs font-semibold px-3 py-1 bg-white/60 rounded-full hover:bg-white/90 transition-all"
          >
            ← Templates
          </button>
          <span className="text-[11px] uppercase tracking-widest opacity-60 font-bold">Preview Mode</span>
        </div>
      )}

      {/* Main Content */}
      <div
        className={cn(
          "relative z-10 w-full my-auto flex flex-col px-2.5 py-2 sm:px-4 sm:py-3 gap-2",
          mode === 'preview' && "pb-16"
        )}
      >
        {/* 1. Header & Cardholder Section */}
        <div className="flex flex-col items-center text-center gap-1.5">
          {showLogo !== false && (
            <div
              className={cn(
                "rounded-full shadow-md ring-2 ring-white/25 relative flex items-center justify-center w-11 h-11 sm:w-14 sm:h-14",
                template.logoImage ? "overflow-hidden p-0" : "p-2"
              )}
              style={{ backgroundColor: stampInactiveColor.hex }}
            >
              {template.logoImage ? (
                <img
                  src={template.logoImage}
                  alt="Brand Logo"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Icon size={22} style={{ color: iconActiveColor.hex }} />
              )}
            </div>
          )}

          <div className="w-full space-y-0.5">
            <h1
              className="text-lg sm:text-2xl font-extrabold tracking-tight uppercase break-words drop-shadow-sm leading-tight"
              style={{ color: textColor.hex }}
            >
              {template.name}
            </h1>
            <p
              className="font-medium text-[11px] sm:text-xs leading-snug opacity-90 w-full px-1 whitespace-normal break-words"
              style={{ color: hexToRgba(mutedColor.hex, mutedColor.opacity) }}
            >
              {taglineText}
            </p>
            {descriptionText && (
              <p
                className="font-normal text-[11px] leading-snug opacity-85 w-full px-1 whitespace-normal break-words"
                style={{ color: hexToRgba(mutedColor.hex, mutedColor.opacity) }}
              >
                {descriptionText}
              </p>
            )}
          </div>

          {(displayName || shortCardCode) && (
            <div
              className="w-full rounded-2xl px-3 py-1.5 flex items-center justify-between gap-2 backdrop-blur-md border"
              style={panelStyle}
            >
              <div className="min-w-0 flex-1 text-left">
                <div
                  className="text-[9px] font-bold uppercase tracking-widest opacity-70 leading-none"
                  style={{ color: textColor.hex }}
                >
                  Cardholder
                </div>
                <div
                  className="text-xs sm:text-sm font-bold break-words leading-tight mt-0.5"
                  style={{ color: textColor.hex }}
                >
                  {displayName || 'Member'}
                </div>
                {shortCardCode && (
                  <div
                    className="text-[10px] font-mono opacity-65 leading-none mt-0.5"
                    style={{ color: textColor.hex }}
                  >
                    ID: {shortCardCode}
                  </div>
                )}
              </div>

              <div
                className="shrink-0 rounded-xl px-2.5 py-1 text-right"
                style={{
                  backgroundColor: stampActiveColor.hex,
                  color: iconActiveColor.hex,
                }}
              >
                <div className="text-xs sm:text-sm font-black leading-none">
                  {stamps}/{totalStamps}
                </div>
                <div className="text-[9px] font-semibold uppercase tracking-wider opacity-85 mt-0.5 leading-none">
                  Stamps
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 2. Stamps & Reward Section */}
        <div
          className="w-full rounded-3xl p-2.5 sm:p-3.5 backdrop-blur-md border flex flex-col items-center gap-2"
          style={panelStyle}
        >
          <div
            className={cn(
              "relative w-full grid grid-cols-5 justify-items-center gap-1.5 sm:gap-2",
              readOnly && !onStampAddTap && !onStampRemoveTap && "pointer-events-none"
            )}
          >
            {Array.from({ length: totalStamps }).map((_, index) => (
              <StampSlot
                key={index}
                index={index}
                active={index < stamps}
                onClick={() => handleStampClick(index)}
                icon={Icon}
                colors={colors}
                sizeClassName={stampSizing.sizeClassName}
                iconSize={stampSizing.iconSize}
                activeBg={stampActiveColor.hex}
                inactiveBg={stampInactiveColor.hex}
                activeIcon={iconActiveColor.hex}
                inactiveIcon={iconInactiveColor.hex}
                inactiveBorder={hexToRgba(iconInactiveColor.hex, 0.5)}
              />
            ))}

            {isCompleted && !isRedeemed && !showReward && (
              <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                <div className="w-36 h-36 sm:w-44 sm:h-44">
                  {giftAnimation && (
                    <Suspense fallback={null}>
                      <LottiePlayer animationData={giftAnimation} loop={true} />
                    </Suspense>
                  )}
                </div>
              </div>
            )}
          </div>

          <div
            className="pt-1.5 border-t w-full text-center"
            style={{ borderColor: hexToRgba(textColor.hex, 0.1) }}
          >
            {isCompleted && !isRedeemed && shouldShowRewardModal ? (
              <div className="space-y-0.5">
                <p className="text-xs sm:text-sm font-extrabold" style={{ color: textColor.hex }}>
                  🎉 Reward Unlocked!
                </p>
                <p className="text-[11px] sm:text-xs opacity-90 leading-snug whitespace-normal break-words" style={{ color: textColor.hex }}>
                  Your next <strong>{rewardName}</strong> is free! Show this to staff.
                </p>
              </div>
            ) : (
              <p className="text-[11px] sm:text-xs font-semibold leading-snug whitespace-normal break-words" style={{ color: textColor.hex }}>
                Reward: <span className="font-bold">{rewardName}</span>
              </p>
            )}
          </div>
        </div>

        {/* 3. QR & Social Section */}
        <div className="w-full flex flex-col items-center gap-1.5">
          {(qrValue || mode === 'preview') && (
            <div
              className="w-full rounded-3xl px-3 py-2 sm:p-3 backdrop-blur-md border flex flex-col items-center text-center gap-1"
              style={panelStyle}
            >
              <div className="rounded-xl bg-white p-1.5 shadow-sm">
                {qrValue ? (
                  <QrCodeDisplay
                    value={qrValue}
                    label="Card QR code"
                    className="h-24 w-24 sm:h-28 sm:w-28 rounded-md"
                  />
                ) : (
                  <div className="h-24 w-24 sm:h-28 sm:w-28 flex items-center justify-center">
                    <QrCode size={80} className="text-gray-900" />
                  </div>
                )}
              </div>

              <div>
                <div
                  className="text-xs font-bold leading-tight"
                  style={{ color: textColor.hex }}
                >
                  Your Card QR
                </div>
                <p
                  className="text-[10px] leading-snug w-full opacity-80 mt-0.5 whitespace-normal break-words"
                  style={{ color: hexToRgba(mutedColor.hex, mutedColor.opacity) }}
                >
                  Show this at checkout. Staff will scan it to add your stamps.
                </p>
              </div>
            </div>
          )}

          {orderedEntries.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-4 pt-0.5">
              {orderedEntries.map(([platform, value]) => {
                const href = normalizeSocialUrl(platform, value);
                const label = `${platform}: ${value}`;
                return (
                  <a
                    key={platform}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={label}
                    title={label}
                    className="inline-flex w-7 h-7 items-center justify-center rounded-full transition-opacity hover:opacity-80"
                    style={{ color: textColor.hex }}
                  >
                    {renderSocialIcon(platform)}
                  </a>
                );
              })}
            </div>
          )}

          {resolvedMapsUrl && (
            <a
              href={resolvedMapsUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Open Google Maps"
              className="inline-flex items-center justify-center gap-1 text-[11px] text-center leading-snug opacity-85 hover:opacity-100 underline underline-offset-4 transition-opacity w-full px-1 whitespace-normal break-words"
              style={{ color: hexToRgba(mutedColor.hex, mutedColor.opacity) }}
            >
              <MapPin size={12} width={12} height={12} className="shrink-0" />
              <span>{resolvedMapsPrompt || 'Open in Google Maps'}</span>
            </a>
          )}
        </div>
      </div>

      {/* Action Bar for Preview */}
      {mode === 'preview' && onCreate && (
        <div className="fixed bottom-4 left-0 right-0 px-6 flex justify-center z-50">
          <button
            onClick={onCreate}
            className="shadow-2xl hover:scale-105 active:scale-95 transition-all bg-black text-white px-7 py-3 rounded-full font-bold text-base flex items-center gap-2"
          >
            Create <Icon size={18} />
          </button>
        </div>
      )}

      {shouldShowRewardModal && (
        <RewardModal
          isOpen={showReward}
          loading={loadingReward}
          reward={rewardData}
          rewardName={rewardName}
          businessName={template.name}
          showCloseButton={!(mode === 'public' || (mode === 'active' && readOnly))}
          scope={mode === 'active' && readOnly ? 'container' : 'fullscreen'}
          onClose={resetCard}
          colors={colors}
        />
      )}
    </div>
  );
};
