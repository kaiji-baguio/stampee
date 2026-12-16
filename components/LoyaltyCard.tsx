import React, { Suspense, lazy, useState, useEffect } from 'react';
import { BackgroundDoodles } from './BackgroundDoodles';
import { StampSlot } from './StampSlot';
import { RewardModal } from './RewardModal';
import { QrCodeDisplay } from './ui/qr-code-display';
import { generateReward } from '../services/rewardService';
import { Template, Transaction } from '../types';
import { cn, resolveHexAndOpacity, hexToRgba } from '../lib/utils';
import { QrCode, Globe, MapPin } from 'lucide-react';
import { siFacebook, siInstagram, siTiktok, siX, siYoutube } from 'simple-icons/icons';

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

  const orderedEntries = orderedSocial
    .map((key) => [key, template.social?.[key]] as const)
    .filter(([, value]) => !!value) as Array<[string, string]>;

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
        return `https://${handle}`;
      default:
        return trimmed;
    }
  };

  const normalizeMapsUrl = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(trimmed)}`;
  };

  const SimpleIcon = ({ icon, ...props }: React.SVGProps<SVGSVGElement> & { icon: { path: string; viewBox?: string } }) => (
    <svg viewBox={icon.viewBox || "0 0 24 24"} aria-hidden="true" {...props}>
      <path fill="currentColor" d={icon.path} />
    </svg>
  );

  const getSocialIcon = (platform: string) => {
    switch (platform) {
      case 'instagram':
        return (props: React.SVGProps<SVGSVGElement>) => <SimpleIcon icon={siInstagram} {...props} />;
      case 'facebook':
        return (props: React.SVGProps<SVGSVGElement>) => <SimpleIcon icon={siFacebook} {...props} />;
      case 'tiktok':
        return (props: React.SVGProps<SVGSVGElement>) => <SimpleIcon icon={siTiktok} {...props} />;
      case 'x':
        return (props: React.SVGProps<SVGSVGElement>) => <SimpleIcon icon={siX} {...props} />;
      case 'youtube':
        return (props: React.SVGProps<SVGSVGElement>) => <SimpleIcon icon={siYoutube} {...props} />;
      case 'website':
        return Globe;
      default:
        return Globe;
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
    if (sizeVariant === 'compact') {
      return { sizeClassName: "w-11 h-11 sm:w-12 sm:h-12", iconSize: 20 };
    }
    return totalStamps > 15
      ? { sizeClassName: "w-11 h-11 sm:w-12 sm:h-12", iconSize: 20 }
      : { sizeClassName: "w-12 h-12 sm:w-14 sm:h-14", iconSize: 24 };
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
        <div className="w-full px-4 py-3 flex justify-between items-center z-50 bg-black/5 backdrop-blur-sm">
          <button
            onClick={onBack}
            className="text-sm font-semibold px-4 py-1.5 bg-white/60 rounded-full hover:bg-white/90 transition-all"
          >
            ← Templates
          </button>
          <span className="text-xs uppercase tracking-widest opacity-60 font-bold">Preview Mode</span>
        </div>
      )}

      {/* Main Single-View Dashboard Content */}
      <div
        className={cn(
          "relative z-10 w-full max-w-md mx-auto flex flex-col px-4 pt-4 pb-6 sm:px-6 sm:py-5 gap-4",
          mode === 'preview' && "pb-24"
        )}
      >
        {/* 1. Header & Cardholder Section */}
        <div className="flex flex-col items-center text-center gap-2.5">
          {showLogo !== false && (
            <div
              className={cn(
                "rounded-full shadow-md ring-4 ring-white/25 relative flex items-center justify-center w-16 h-16 sm:w-20 sm:h-20",
                template.logoImage ? "overflow-hidden p-0" : "p-3.5"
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
                <Icon size={34} style={{ color: iconActiveColor.hex }} />
              )}
            </div>
          )}

          <div className="space-y-1">
            <h1
              className="text-2xl sm:text-3xl font-extrabold tracking-tight uppercase break-words drop-shadow-sm leading-tight"
              style={{ color: textColor.hex }}
            >
              {template.name}
            </h1>
            <p
              className="font-medium text-xs sm:text-sm leading-snug opacity-90 max-w-xs mx-auto"
              style={{ color: hexToRgba(mutedColor.hex, mutedColor.opacity) }}
            >
              {taglineText}
            </p>
          </div>

          {(displayName || shortCardCode) && (
            <div
              className="w-full rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 backdrop-blur-md border"
              style={panelStyle}
            >
              <div className="min-w-0 text-left space-y-0.5">
                <div
                  className="text-[10px] font-bold uppercase tracking-widest opacity-70"
                  style={{ color: textColor.hex }}
                >
                  Cardholder
                </div>
                <div
                  className="text-sm sm:text-base font-bold truncate leading-snug"
                  style={{ color: textColor.hex }}
                >
                  {displayName || 'Member'}
                </div>
                {shortCardCode && (
                  <div
                    className="text-[11px] font-mono opacity-65 leading-none"
                    style={{ color: textColor.hex }}
                  >
                    ID: {shortCardCode}
                  </div>
                )}
              </div>

              <div
                className="shrink-0 rounded-xl px-3 py-1.5 text-right"
                style={{
                  backgroundColor: stampActiveColor.hex,
                  color: iconActiveColor.hex,
                }}
              >
                <div className="text-base sm:text-lg font-black leading-none">
                  {stamps}/{totalStamps}
                </div>
                <div className="text-[10px] font-semibold uppercase tracking-wider opacity-85 mt-1 leading-none">
                  Stamps
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 2. Stamps & Reward Section */}
        <div
          className="rounded-3xl p-4 sm:p-5 backdrop-blur-md border flex flex-col items-center gap-3.5"
          style={panelStyle}
        >
          <div
            className={cn(
              "relative w-full grid grid-cols-5 justify-items-center gap-2 sm:gap-2.5",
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
                <div className="w-48 h-48 sm:w-56 sm:h-56">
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
            className="pt-3 border-t w-full text-center"
            style={{ borderColor: hexToRgba(textColor.hex, 0.1) }}
          >
            {isCompleted && !isRedeemed && shouldShowRewardModal ? (
              <div className="space-y-1">
                <p className="text-sm sm:text-base font-extrabold" style={{ color: textColor.hex }}>
                  🎉 Reward Unlocked!
                </p>
                <p className="text-xs sm:text-sm opacity-90 leading-snug" style={{ color: textColor.hex }}>
                  Your next <strong>{rewardName}</strong> is free! Show this to staff.
                </p>
              </div>
            ) : (
              <p className="text-xs sm:text-sm font-semibold leading-snug" style={{ color: textColor.hex }}>
                Reward: <span className="font-bold">{rewardName}</span>
              </p>
            )}
          </div>
        </div>

        {/* 3. QR & Social Section */}
        <div className="flex flex-col items-center gap-3">
          {(qrValue || mode === 'preview') && (
            <div
              className="w-full rounded-3xl px-4 py-5 sm:p-5 backdrop-blur-md border flex flex-col items-center text-center gap-3"
              style={panelStyle}
            >
              <div className="rounded-2xl bg-white p-2.5 shadow-sm">
                {qrValue ? (
                  <QrCodeDisplay
                    value={qrValue}
                    label="Card QR code"
                    className="h-44 w-44 sm:h-48 sm:w-48 rounded-lg"
                  />
                ) : (
                  <div className="h-44 w-44 sm:h-48 sm:w-48 flex items-center justify-center">
                    <QrCode size={140} className="text-gray-900" />
                  </div>
                )}
              </div>

              <div className="space-y-0.5">
                <div
                  className="text-sm font-bold leading-tight"
                  style={{ color: textColor.hex }}
                >
                  Your Card QR
                </div>
                <p
                  className="text-xs leading-relaxed max-w-xs mx-auto opacity-80"
                  style={{ color: hexToRgba(mutedColor.hex, mutedColor.opacity) }}
                >
                  Show this at checkout. Staff will scan it to add your stamps.
                </p>
              </div>
            </div>
          )}

          {orderedEntries.length > 0 && (
            <div className="flex items-center justify-center gap-4 py-0.5">
              {orderedEntries.map(([platform, value]) => {
                const IconEl = getSocialIcon(platform);
                const href = normalizeSocialUrl(platform, value as string);
                const label = `${platform}: ${value}`;
                return (
                  <a
                    key={platform}
                    href={href}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={label}
                    title={label}
                    className="w-7 h-7 flex items-center justify-center transition-opacity hover:opacity-80"
                    style={{ color: textColor.hex }}
                  >
                    <IconEl size={18} />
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
              className="mt-0.5 inline-flex items-center justify-center gap-1.5 text-xs text-center leading-snug opacity-85 hover:opacity-100 underline underline-offset-4 transition-opacity max-w-xs"
              style={{ color: hexToRgba(mutedColor.hex, mutedColor.opacity) }}
            >
              <MapPin size={14} className="shrink-0" />
              <span>{resolvedMapsPrompt || 'Open in Google Maps'}</span>
            </a>
          )}
        </div>
      </div>

      {/* Action Bar for Preview */}
      {mode === 'preview' && onCreate && (
        <div className="fixed bottom-6 left-0 right-0 px-6 flex justify-center z-50">
          <button
            onClick={onCreate}
            className="shadow-2xl hover:scale-105 active:scale-95 transition-all bg-black text-white px-8 py-4 rounded-full font-bold text-lg flex items-center gap-2"
          >
            Create <Icon size={20} />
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
