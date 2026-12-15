import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Button } from './ui/button';
import { fetchPublicCampaignSignupContext } from '../lib/db/publicSignup';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const SERVICE_UNAVAILABLE_MESSAGE = 'Service is temporarily unavailable. Please try again later.';

export interface ClaimCardPayload {
  type: 'claim_card';
  claimId: string;
  slug: string;
  campaignId: string;
  name: string;
  email: string;
  mobile: string;
  createdAt: string;
}

function getClaimStorageKey(slug: string, campaignId: string) {
  return `stampee_claim_${slug}_${campaignId}`;
}

function createClaimId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `claim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export const PublicCampaignSignupPage: React.FC = () => {
  const navigate = useNavigate();
  const { slug, campaignId } = useParams<{ slug: string; campaignId: string }>();
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [checkingCard, setCheckingCard] = useState(false);
  const [error, setError] = useState('');
  const [context, setContext] = useState<Awaited<ReturnType<typeof fetchPublicCampaignSignupContext>>>(null);
  const [claimPayload, setClaimPayload] = useState<ClaimCardPayload | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');

  useEffect(() => {
    if (!slug || !campaignId) return;
    try {
      const saved = localStorage.getItem(getClaimStorageKey(slug, campaignId));
      if (saved) {
        const parsed = JSON.parse(saved) as ClaimCardPayload;
        if (parsed?.type === 'claim_card' && parsed.claimId) {
          setClaimPayload(parsed);
        }
      }
    } catch {
      // Ignore malformed localStorage entries
    }
  }, [campaignId, slug]);

  useEffect(() => {
    if (!isSupabaseConfigured || !slug || !campaignId) {
      setLoading(false);
      return;
    }

    let active = true;
    void (async () => {
      const payload = await fetchPublicCampaignSignupContext(slug, campaignId);
      if (!active) return;
      setContext(payload);
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [campaignId, slug]);

  const findClaimedCardUniqueId = async (payloadToMatch: ClaimCardPayload): Promise<string | null> => {
    if (!campaignId) return null;

    const { data, error: queryError } = await supabase
      .from('issued_cards')
      .select('unique_id, campaign_id, created_at, customers!inner(name, email, mobile)')
      .eq('campaign_id', campaignId)
      .order('created_at', { ascending: false })
      .limit(15);

    if (queryError || !data) {
      return null;
    }

    const normalizedName = payloadToMatch.name.trim().toLowerCase();
    const normalizedMobile = payloadToMatch.mobile.trim();
    const normalizedEmail = payloadToMatch.email.trim().toLowerCase();

    const matched = data.find((row: {
      unique_id?: string;
      customers?: { name?: string; email?: string; mobile?: string } | Array<{ name?: string; email?: string; mobile?: string }>;
    }) => {
      const cust = Array.isArray(row.customers) ? row.customers[0] : row.customers;
      if (!cust || !row.unique_id) return false;
      const nameMatch = (cust.name ?? '').trim().toLowerCase() === normalizedName;
      const mobileMatch = Boolean(normalizedMobile) && (cust.mobile ?? '').trim() === normalizedMobile;
      const emailMatch = Boolean(normalizedEmail) && (cust.email ?? '').trim().toLowerCase() === normalizedEmail;
      return Boolean(mobileMatch) || Boolean(emailMatch) || nameMatch;
    });

    return matched?.unique_id ?? null;
  };

  useEffect(() => {
    if (!isSupabaseConfigured || !slug || !campaignId || !claimPayload) return;

    let cancelled = false;
    const poll = async () => {
      if (cancelled) return;
      const uniqueId = await findClaimedCardUniqueId(claimPayload);
      if (cancelled || !uniqueId) return;

      try {
        localStorage.removeItem(getClaimStorageKey(slug, campaignId));
      } catch {
        // Ignore storage errors
      }
      navigate(`/${slug}/${uniqueId}`, { replace: true });
    };

    void poll();
    const intervalId = window.setInterval(() => {
      void poll();
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [campaignId, claimPayload, navigate, slug]);

  const disabled = context?.campaign.isEnabled === false;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Name is required.');
      return;
    }
    if (!slug || !campaignId) {
      setError('Invalid signup link.');
      return;
    }

    setSubmitting(true);
    const nextClaim: ClaimCardPayload = {
      type: 'claim_card',
      claimId: createClaimId(),
      slug,
      campaignId,
      name: trimmedName,
      email: email.trim(),
      mobile: mobile.trim(),
      createdAt: new Date().toISOString(),
    };

    try {
      localStorage.setItem(getClaimStorageKey(slug, campaignId), JSON.stringify(nextClaim));
    } catch {
      // Continue even if storage is restricted
    }

    setClaimPayload(nextClaim);
    setSubmitting(false);
  };

  const handleCheckClaimedCard = async () => {
    if (!slug || !campaignId || !claimPayload) return;
    setError('');
    setCheckingCard(true);
    try {
      const uniqueId = await findClaimedCardUniqueId(claimPayload);
      if (uniqueId) {
        try {
          localStorage.removeItem(getClaimStorageKey(slug, campaignId));
        } catch {
          // Ignore storage errors
        }
        navigate(`/${slug}/${uniqueId}`, { replace: true });
        return;
      }

      setError('Card not found yet. Please ask staff to scan your Claim QR first.');
    } catch {
      setError('Unable to check your card right now. Please try again.');
    } finally {
      setCheckingCard(false);
    }
  };

  const handleResetClaim = () => {
    if (slug && campaignId) {
      try {
        localStorage.removeItem(getClaimStorageKey(slug, campaignId));
      } catch {
        // Ignore storage errors
      }
    }
    setClaimPayload(null);
    setName('');
    setEmail('');
    setMobile('');
    setError('');
  };

  if (loading) {
    return (
      <div className="h-screen flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!isSupabaseConfigured) {
    return (
      <div className="h-screen flex items-center justify-center px-6 text-center text-muted-foreground">
        {SERVICE_UNAVAILABLE_MESSAGE}
      </div>
    );
  }

  if (!context) {
    return (
      <div className="h-screen flex items-center justify-center px-6 text-center text-muted-foreground">
        Campaign signup link is invalid.
      </div>
    );
  }

  const encodedClaimValue = claimPayload ? JSON.stringify(claimPayload) : '';
  const qrImageUrl = encodedClaimValue
    ? `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=12&data=${encodeURIComponent(encodedClaimValue)}`
    : '';

  return (
    <div className="min-h-screen bg-[#f5f5f7] px-4 py-10 sm:px-6 sm:py-14">
      <div className="mx-auto w-full max-w-xl">
        <section className="rounded-[2rem] border border-black/[0.08] bg-white p-6 shadow-[0_24px_64px_-38px_rgba(0,0,0,0.35)] sm:p-8">
          <p className="text-[0.68rem] font-semibold uppercase tracking-[0.26em] text-[#6e6e73]">Loyalty Signup</p>
          <h1 className="mt-3 text-[clamp(1.9rem,5vw,2.7rem)] font-black leading-[0.96] tracking-[-0.03em] text-[#1d1d1f]">
            {context.owner.businessName}
          </h1>
          <p className="mt-3 text-[0.98rem] leading-7 text-[#4f5258]">
            Join <span className="font-semibold text-[#1d1d1f]">{context.campaign.name}</span> to start collecting stamps.
          </p>

          {claimPayload ? (
            <div className="mt-6 rounded-2xl border border-black/10 bg-[#fafafa] p-6 text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#6e6e73]">
                Claim at First Stamp
              </p>
              <h2 className="mt-2 text-xl font-bold text-[#1d1d1f]">
                Show this QR to your barista
              </h2>
              <p className="mt-1 text-sm text-[#4f5258]">
                Keep this screen open—as soon as staff scans it, you will be sent to your card so you can bookmark it.
              </p>

              <div className="mx-auto mt-5 flex w-fit flex-col items-center rounded-2xl border border-black/10 bg-white p-4 shadow-sm">
                <img
                  src={qrImageUrl}
                  alt="Claim loyalty card QR code"
                  className="h-56 w-56 rounded-lg object-contain"
                />
                <span className="mt-2 font-mono text-xs text-[#6e6e73]">
                  {claimPayload.claimId.slice(0, 8).toUpperCase()}
                </span>
              </div>

              <div className="mt-5 rounded-xl border border-black/8 bg-white px-4 py-3 text-left text-sm text-[#1d1d1f]">
                <div><span className="text-[#6e6e73]">Name:</span> {claimPayload.name}</div>
                {claimPayload.mobile && (
                  <div className="mt-1"><span className="text-[#6e6e73]">Mobile:</span> {claimPayload.mobile}</div>
                )}
                {claimPayload.email && (
                  <div className="mt-1"><span className="text-[#6e6e73]">Email:</span> {claimPayload.email}</div>
                )}
              </div>

              <p className="mt-3 text-xs text-[#6e6e73]">
                Waiting for staff scan...
              </p>

              {error && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                  {error}
                </div>
              )}

              <Button
                type="button"
                onClick={handleCheckClaimedCard}
                disabled={checkingCard}
                className="mt-4 h-12 w-full rounded-xl bg-[#1d1d1f] text-sm font-semibold text-white hover:bg-black/85"
              >
                {checkingCard ? 'Checking card...' : 'Open My Card Now'}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={handleResetClaim}
                disabled={checkingCard}
                className="mt-2.5 h-11 w-full rounded-xl border-black/15 text-sm font-medium text-[#1d1d1f]"
              >
                Edit Details / Start Over
              </Button>
            </div>
          ) : (
            <>
              {disabled && (
                <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">
                  New signups are currently paused for this campaign. Show an existing card QR or enter your details to prepare a claim QR.
                </div>
              )}

              <form onSubmit={handleSubmit} className="mt-6 space-y-5">
                <div className="grid gap-2">
                  <Label htmlFor="name" className="text-sm font-medium text-[#1d1d1f]">
                    Name <span className="text-[#d73a49]">*</span>
                  </Label>
                  <Input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Your full name"
                    autoComplete="name"
                    required
                    className="h-12 rounded-xl border-black/10 text-[#1d1d1f] placeholder:text-[#8f9197]"
                  />
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="email" className="text-sm font-medium text-[#1d1d1f]">
                    Email <span className="text-[#6e6e73]">(Optional)</span>
                  </Label>
                  <Input
                    id="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@example.com"
                    autoComplete="email"
                    type="email"
                    className="h-12 rounded-xl border-black/10 text-[#1d1d1f] placeholder:text-[#8f9197]"
                  />
                  <p className="text-xs leading-5 text-[#6e6e73]">Used for card recovery and reward updates.</p>
                </div>

                <div className="grid gap-2">
                  <Label htmlFor="mobile" className="text-sm font-medium text-[#1d1d1f]">
                    Mobile Number <span className="text-[#6e6e73]">(Optional)</span>
                  </Label>
                  <Input
                    id="mobile"
                    value={mobile}
                    onChange={(e) => setMobile(e.target.value)}
                    placeholder="09xxxxxxxxx"
                    autoComplete="tel"
                    className="h-12 rounded-xl border-black/10 text-[#1d1d1f] placeholder:text-[#8f9197]"
                  />
                  <p className="text-xs leading-5 text-[#6e6e73]">Helps staff find your card quickly.</p>
                </div>

                {error && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    {error}
                  </div>
                )}

                <Button
                  type="submit"
                  className="h-12 w-full rounded-xl bg-[#1d1d1f] text-sm font-semibold text-white hover:bg-black/85"
                  disabled={submitting}
                >
                  {submitting ? 'Preparing QR...' : 'Generate Claim QR'}
                </Button>
              </form>
            </>
          )}
        </section>
      </div>
    </div>
  );
};
