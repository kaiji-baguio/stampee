import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "./ui/table";
import { Button } from "./ui/button";
import { Badge } from "./ui/badge";
import {
  Plus, Search, CreditCard, MoreHorizontal, Trash, ExternalLink, Lock, QrCode, CheckCircle2
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { cn } from "../lib/utils";
import { Customer, Template, IssuedCard, Transaction } from '../types';
import { KioskMode } from './KioskMode';
import { IssueCardDialog } from './IssueCardDialog';
import { resolveCardTemplate, toStoredTemplate } from '../lib/templateSerialization';
import { useAuth } from './AuthProvider';
import { buildPublicCardUrl } from '../lib/links';
import { ScanDetectionResult, ScanQrDialog } from './ScanQrDialog';
import { insertIssuedCard, updateIssuedCard, deleteIssuedCard, insertTransaction, inspectScannedCard } from '../lib/db/issuedCards';
import { upsertCustomer } from '../lib/db/customers';
import { useSubscriptionContext } from './SubscriptionContext';

interface IssuedCardsPageProps {
  customers: Customer[];
  campaigns: Template[];
  setCustomers: React.Dispatch<React.SetStateAction<Customer[]>>;
  refreshData?: () => Promise<void>;
  dataReady?: boolean;
}

type ParsedClaimPayload = {
  type: 'claim_card';
  claimId?: string;
  slug?: string;
  campaignId: string;
  name: string;
  email?: string;
  mobile?: string;
};

const parseClaimPayload = (rawValue: string): ParsedClaimPayload | null => {
  const trimmed = rawValue.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(trimmed) as Partial<ParsedClaimPayload>;
    if (
      parsed?.type === 'claim_card' &&
      typeof parsed.campaignId === 'string' &&
      typeof parsed.name === 'string' &&
      parsed.name.trim().length > 0
    ) {
      return {
        type: 'claim_card',
        claimId: parsed.claimId,
        slug: parsed.slug,
        campaignId: parsed.campaignId.trim(),
        name: parsed.name.trim(),
        email: typeof parsed.email === 'string' ? parsed.email.trim() : '',
        mobile: typeof parsed.mobile === 'string' ? parsed.mobile.trim() : '',
      };
    }
    return null;
  } catch {
    return null;
  }
};

export const IssuedCardsPage: React.FC<IssuedCardsPageProps> = ({ customers, campaigns, setCustomers, refreshData, dataReady = false }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState("");
  const { currentOwner, isEmailVerified, isStaff, currentUser } = useAuth();
  useSubscriptionContext();
  const canIssue = isEmailVerified;
  const [mutationBusy, setMutationBusy] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [claimConfirmation, setClaimConfirmation] = useState("");
  const processedClaimIdsRef = useRef<Set<string>>(new Set());
  const claimInFlightRef = useRef(false);

  const [isIssueOpen, setIsIssueOpen] = useState(false);
  const [activeKioskData, setActiveKioskData] = useState<{ customer: Customer, card: IssuedCard, template: Template } | null>(null);
  const [isScanOpen, setIsScanOpen] = useState(false);

  useEffect(() => {
    const handler = () => setIsScanOpen(true);
    window.addEventListener('open-qr-scan', handler);
    return () => window.removeEventListener('open-qr-scan', handler);
  }, []);

  const [preSelectedCampaign, setPreSelectedCampaign] = useState<Template | null>(null);
  const [preSelectedCustomer, setPreSelectedCustomer] = useState<Customer | null>(null);

  const findKioskMatch = useCallback((cardId: string) => {
    for (const customer of customers) {
      const found = customer.cards.find((card) => card.uniqueId === cardId);
      if (!found) continue;
      const template = resolveCardTemplate(found, campaigns);
      if (!template) return null;
      return { customer, card: found, template };
    }
    return null;
  }, [campaigns, customers]);

  const handleUpdateCard = async (customerId: string, cardId: string, updates: Partial<IssuedCard>) => {
    setMutationBusy(true);
    setMutationError("");
    const dbUpdates: Parameters<typeof updateIssuedCard>[1] = {};
    if (updates.stamps !== undefined) dbUpdates.stamps = updates.stamps;
    if (updates.status !== undefined) dbUpdates.status = updates.status;
    if (updates.completedDate !== undefined) dbUpdates.completedDate = updates.completedDate;
    if (updates.lastVisit !== undefined) dbUpdates.lastVisit = updates.lastVisit;

    let wroteData = false;
    try {
      if (Object.keys(dbUpdates).length > 0) {
        const updateResult = await updateIssuedCard(cardId, dbUpdates);
        if (!updateResult.ok) {
          throw new Error(updateResult.error ?? "Failed to update the card.");
        }
        wroteData = true;
      }

      if (updates.history) {
        const existingCard = customers
          .find(c => c.id === customerId)?.cards
          .find(c => c.id === cardId);
        const existingIds = new Set((existingCard?.history ?? []).map(t => t.id));
        const newTxs = updates.history.filter(t => !existingIds.has(t.id));
        for (const tx of newTxs) {
          const txResult = await insertTransaction(cardId, tx);
          if (!txResult.ok) {
            throw new Error(txResult.error ?? "Failed to record the card activity.");
          }
          wroteData = true;
        }
      }

      setCustomers(prev => prev.map(c => {
        if (c.id === customerId) {
          return {
            ...c,
            cards: c.cards.map(card => card.id === cardId ? { ...card, ...updates } : card)
          };
        }
        return c;
      }));

      if (activeKioskData && activeKioskData.customer.id === customerId) {
        setActiveKioskData(prev => {
          if (!prev) return null;
          return { ...prev, card: { ...prev.card, ...updates } };
        });
      }
    } catch (error) {
      if (wroteData) {
        await refreshData?.();
      }
      setMutationError("Unable to update this card right now. Please try again.");
      throw error;
    } finally {
      setMutationBusy(false);
    }
  };

  const handleRevokeCard = async (customerId: string, cardId: string) => {
    if (confirm("Are you sure you want to revoke this card? This cannot be undone.")) {
      setMutationBusy(true);
      setMutationError("");
      try {
        const result = await deleteIssuedCard(cardId);
        if (!result.ok) {
          throw new Error(result.error ?? "Failed to revoke the card.");
        }
        setCustomers(prev => prev.map(c => {
          if (c.id === customerId) {
            return { ...c, cards: c.cards.filter(card => card.id !== cardId) };
          }
          return c;
        }));
      } catch {
        setMutationError("Unable to revoke this card right now. Please try again.");
      } finally {
        setMutationBusy(false);
      }
    }
  };

  const handleKioskIssueNew = (customer: Customer, template: Template) => {
    if (!canIssue) return;
    if (template.isEnabled === false) {
      setMutationError("This campaign is disabled and cannot issue new cards.");
      return;
    }
    setPreSelectedCampaign(template);
    setPreSelectedCustomer(customer);
    setIsIssueOpen(true);
  };

  const openIssueWizard = () => {
    if (!canIssue) return;
    setPreSelectedCampaign(null);
    setPreSelectedCustomer(null);
    setIsIssueOpen(true);
  };

  const handleIssueCard = useCallback(async (
    campaign: Template,
    customer: Customer | null,
    newCustomerData: { name: string, email: string, mobile: string }
  ): Promise<IssuedCard> => {
    if (!currentOwner) {
      throw new Error("You must be signed in as an owner or staff member to issue cards.");
    }
    if (campaign.isEnabled === false) {
      throw new Error("This campaign is disabled and cannot issue new cards.");
    }

    const actorName = currentUser?.businessName ?? "Owner";
    const actorRole = currentUser?.role ?? "owner";
    const actorId = currentUser?.id;

    let targetCustomer = customer;

    if (!targetCustomer) {
      const newId = `cust-${Date.now()}`;
      targetCustomer = {
        id: newId,
        name: newCustomerData.name,
        email: newCustomerData.email,
        mobile: newCustomerData.mobile,
        status: "Active",
        cards: []
      };
      const customerResult = await upsertCustomer(
        { id: newId, name: newCustomerData.name, email: newCustomerData.email, mobile: newCustomerData.mobile, status: 'Active' },
        currentOwner.id
      );
      if (!customerResult.ok) {
        throw new Error(customerResult.error ?? "Failed to create the customer record.");
      }
    }

    const now = new Date();
    const initialTransaction: Transaction = {
      id: `tx-init-${Date.now()}`,
      type: 'issued',
      amount: 0,
      date: now.toLocaleString(undefined, {
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit', hour12: true
      }),
      timestamp: now.getTime(),
      title: "Card Issued",
      actorName,
      actorRole,
      actorId
    };

    const newCard: IssuedCard = {
      id: `card-${Date.now()}`,
      uniqueId: crypto.randomUUID(),
      campaignId: campaign.id,
      campaignName: campaign.name,
      stamps: 0,
      lastVisit: new Date().toISOString().split('T')[0],
      status: 'Active',
      history: [initialTransaction],
      templateSnapshot: toStoredTemplate(campaign)
    };

    const cardResult = await insertIssuedCard({
      id: newCard.id,
      uniqueId: newCard.uniqueId,
      customerId: targetCustomer.id,
      campaignId: campaign.id,
      campaignName: campaign.name,
      templateSnapshot: toStoredTemplate(campaign),
    }, currentOwner.id);
    if (!cardResult.ok) {
      throw new Error(cardResult.error ?? "Failed to create the card.");
    }

    const txResult = await insertTransaction(newCard.id, initialTransaction);
    if (!txResult.ok) {
      throw new Error(txResult.error ?? "Failed to record the initial transaction.");
    }

    const targetId = targetCustomer.id;
    const customerToAdd = targetCustomer;

    setCustomers(prev => {
      const exists = prev.find(c => c.id === targetId);
      if (exists) {
        return prev.map(c => c.id === targetId
          ? { ...c, cards: [...c.cards, newCard] }
          : c
        );
      } else {
        return [...prev, { ...customerToAdd, cards: [newCard] }];
      }
    });

    return newCard;
  }, [currentOwner, currentUser, setCustomers]);

  const extractCardId = (value: string) => {
    let raw = value.trim();
    if (!raw) return "";
    try {
      const url = new URL(raw);
      const parts = url.pathname.split('/').filter(Boolean);
      raw = parts[parts.length - 1] ?? raw;
    } catch {
      // not a URL
    }
    raw = raw.replace(/^#/, '');
    raw = raw.replace(/\/+$/, '');
    const segments = raw.split('/').filter(Boolean);
    return segments[segments.length - 1] ?? raw;
  };

  const clearKioskQuery = useCallback(() => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('kiosk');
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  useEffect(() => {
    const kioskId = searchParams.get('kiosk');
    if (!kioskId || !dataReady || activeKioskData) return;

    const match = findKioskMatch(kioskId);
    clearKioskQuery();

    if (!match) {
      setMutationError("Card not found. Try scanning again.");
      return;
    }

    setMutationError("");
    setActiveKioskData(match);
  }, [activeKioskData, clearKioskQuery, dataReady, findKioskMatch, searchParams]);

  const handleScanResult = useCallback(async (value: string): Promise<ScanDetectionResult> => {
    const claim = parseClaimPayload(value);
    if (claim) {
      if (claimInFlightRef.current) {
        return { ok: true };
      }

      if (claim.claimId && processedClaimIdsRef.current.has(claim.claimId)) {
        return { ok: false, message: "This claim QR has already been scanned." };
      }

      if (!currentOwner) {
        return { ok: false, message: "Sign in to claim loyalty cards." };
      }
      if (!canIssue) {
        return { ok: false, message: "Confirm your email before issuing cards." };
      }

      const targetCampaign = campaigns.find((c) => c.id === claim.campaignId);
      if (!targetCampaign) {
        return { ok: false, message: "Campaign for this claim QR was not found." };
      }
      if (targetCampaign.isEnabled === false) {
        return { ok: false, message: "This campaign is currently disabled." };
      }

      claimInFlightRef.current = true;
      if (claim.claimId) {
        processedClaimIdsRef.current.add(claim.claimId);
      }

      try {
        const existingCustomer =
          customers.find(
            (c) =>
              (claim.mobile && c.mobile && c.mobile.trim() === claim.mobile) ||
              (claim.email && c.email && c.email.trim().toLowerCase() === claim.email.toLowerCase())
          ) ?? null;

        const createdCard = await handleIssueCard(targetCampaign, existingCustomer, {
          name: claim.name,
          email: claim.email ?? '',
          mobile: claim.mobile ?? '',
        });

        const now = new Date();
        const firstStampTx: Transaction = {
          id: `tx-first-${Date.now()}`,
          type: 'stamp_add',
          amount: 1,
          date: now.toLocaleString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
            hour12: true,
          }),
          timestamp: now.getTime(),
          title: 'First Stamp (Claimed)',
          remarks: claim.claimId ? `Claim ID: ${claim.claimId}` : undefined,
          actorName: currentUser?.businessName ?? 'Owner',
          actorRole: currentUser?.role ?? 'owner',
          actorId: currentUser?.id,
        };

        await updateIssuedCard(createdCard.id, {
          stamps: 1,
          lastVisit: new Date().toISOString().split('T')[0],
        });
        await insertTransaction(createdCard.id, firstStampTx);

        const stampedCard: IssuedCard = {
          ...createdCard,
          stamps: 1,
          history: [firstStampTx, ...createdCard.history],
        };

        const resolvedCustomer: Customer = existingCustomer
          ? {
              ...existingCustomer,
              cards: existingCustomer.cards
                .map((c) => (c.id === createdCard.id ? stampedCard : c))
                .concat(existingCustomer.cards.some((c) => c.id === createdCard.id) ? [] : [stampedCard]),
            }
          : {
              id: `cust-claimed-${stampedCard.uniqueId}`,
              name: claim.name,
              email: claim.email ?? '',
              mobile: claim.mobile ?? '',
              status: 'Active',
              cards: [stampedCard],
            };

        if (refreshData) {
          await refreshData();
        }

        setMutationError('');
        setClaimConfirmation(`Card created for ${claim.name} with 1st stamp added.`);
        setActiveKioskData({
          customer: resolvedCustomer,
          card: stampedCard,
          template: targetCampaign,
        });
        return { ok: true };
      } catch {
        if (claim.claimId) {
          processedClaimIdsRef.current.delete(claim.claimId);
        }
        return { ok: false, message: "Unable to claim card right now. Please try again." };
      } finally {
        claimInFlightRef.current = false;
      }
    }

    const cardId = extractCardId(value);
    if (!cardId) {
      return { ok: false, message: "QR code is invalid. Try scanning again." };
    }

    const match = findKioskMatch(cardId);
    if (match) {
      setMutationError("");
      setActiveKioskData(match);
      return { ok: true };
    }

    const inspection = await inspectScannedCard(cardId);
    if (inspection.status === 'foreign') {
      return { ok: false, message: "This card is not part of your business." };
    }

    if (inspection.status === 'owned') {
      if (refreshData) {
        await refreshData();
      }
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('kiosk', cardId);
        return next;
      }, { replace: true });
      return { ok: true };
    }

    return { ok: false, message: "Card not found. Try scanning again." };
  }, [canIssue, campaigns, currentOwner, currentUser, customers, findKioskMatch, handleIssueCard, refreshData, setSearchParams]);

  const flatList = customers.flatMap(c => c.cards.map(card => ({ customer: c, card })));

  const sortedList = flatList.sort((a, b) => {
    if (a.card.status === 'Active' && b.card.status === 'Redeemed') return -1;
    if (a.card.status === 'Redeemed' && b.card.status === 'Active') return 1;
    return 0;
  });

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredList = sortedList.filter(({ customer, card }) =>
    (customer.name || "").toLowerCase().includes(normalizedQuery) ||
    (customer.email || "").toLowerCase().includes(normalizedQuery) ||
    (customer.mobile || "").toLowerCase().includes(normalizedQuery) ||
    (card.campaignName || "").toLowerCase().includes(normalizedQuery) ||
    (card.uniqueId || "").toLowerCase().includes(normalizedQuery) ||
    (card.id || "").toLowerCase().includes(normalizedQuery)
  );

  const cardRows = filteredList
    .map(({ customer, card }) => {
      const campaign = resolveCardTemplate(card, campaigns);
      if (!campaign) return null;

      const progress = (card.stamps / campaign.totalStamps) * 100;
      const canRedeem = card.stamps >= campaign.totalStamps;
      const isRedeemed = card.status === 'Redeemed';
      const isArchivedCampaign = card.campaignId === null;

      return {
        customer,
        card,
        campaign,
        progress,
        canRedeem,
        isRedeemed,
        isArchivedCampaign,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  const openPublicLink = (uniqueId: string) => {
    const slug = currentOwner?.slug;
    if (!slug) return;
    window.open(buildPublicCardUrl(slug, uniqueId), '_blank');
  };

  return (
    <div className="min-h-full space-y-6 bg-gray-50/50 p-4 md:h-full md:overflow-y-auto md:p-8">
      {activeKioskData && (
        <KioskMode
          customer={activeKioskData.customer}
          card={activeKioskData.card}
          template={activeKioskData.template}
          onClose={() => setActiveKioskData(null)}
          onUpdateCard={handleUpdateCard}
          onIssueNew={handleKioskIssueNew}
          canIssue={canIssue}
          allowRedeem={true}
          actorName={currentUser?.businessName ?? "Owner"}
          actorRole={currentUser?.role ?? "owner"}
          actorId={currentUser?.id}
          onScanRequest={() => setIsScanOpen(true)}
          mutationBusy={mutationBusy}
        />
      )}

      <IssueCardDialog
        isOpen={isIssueOpen}
        onClose={() => setIsIssueOpen(false)}
        campaigns={campaigns}
        customers={customers}
        onIssue={handleIssueCard}
        preSelectedCampaign={preSelectedCampaign}
        preSelectedCustomer={preSelectedCustomer}
      />

      <ScanQrDialog
        isOpen={isScanOpen}
        onClose={() => setIsScanOpen(false)}
        onDetected={handleScanResult}
      />

      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
        <div className="min-w-0">
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-foreground">Issued Cards</h1>
          <p className="text-sm text-muted-foreground md:text-base">Monitor active cards and open Kiosk Mode for stamping.</p>
        </div>
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center lg:w-auto lg:justify-end">
          <Button variant="outline" className="w-full gap-2 rounded-full sm:w-auto" onClick={() => setIsScanOpen(true)}>
            <QrCode size={16} /> Scan QR
          </Button>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
            <Button onClick={openIssueWizard} className="w-full gap-2 rounded-full px-6 shadow-sm sm:w-auto" disabled={!canIssue}>
              <Plus size={16} /> Issue New Card
            </Button>
            {!canIssue && (
              <div className="flex items-center gap-2 text-xs text-amber-600 sm:justify-end">
                <Lock size={12} /> Confirm your email to issue cards.
              </div>
            )}
          </div>
        </div>
      </div>

      {claimConfirmation && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 size={16} className="shrink-0 text-emerald-600" />
            <span>{claimConfirmation}</span>
          </div>
          <button
            type="button"
            onClick={() => setClaimConfirmation("")}
            className="text-xs font-semibold text-emerald-900 underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {mutationError && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {mutationError}
        </div>
      )}

      <div className="flex w-full items-center space-x-2 rounded-lg border bg-white px-3 py-2 shadow-sm focus-within:ring-2 focus-within:ring-ring sm:max-w-sm">
        <Search className="text-gray-400" size={20} />
        <input
          className="flex-1 outline-none text-sm bg-transparent placeholder:text-muted-foreground"
          placeholder="Find a card..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div className="rounded-xl border bg-white shadow-sm">
        {cardRows.length === 0 ? (
          <div className="flex h-32 items-center justify-center px-4 text-center text-sm text-muted-foreground">
            No cards found. Issue one to get started.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Customer</TableHead>
                  <TableHead>Campaign</TableHead>
                  <TableHead>Stamps</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cardRows.map(({ customer, card, campaign, progress, canRedeem, isRedeemed, isArchivedCampaign }) => (
                  <TableRow key={card.id}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <CreditCard size={15} className="text-muted-foreground" />
                        <span>{customer.name}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">{customer.mobile || customer.email || card.uniqueId.slice(0, 8)}</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <span>{card.campaignName}</span>
                        {isArchivedCampaign && <Badge variant="outline">Archived</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="text-sm font-medium">{card.stamps} / {campaign.totalStamps}</div>
                      <div className="mt-1 h-1.5 w-24 overflow-hidden rounded-full bg-gray-100">
                        <div
                          className={cn("h-full transition-all", isRedeemed ? "bg-gray-400" : "bg-primary")}
                          style={{ width: `${Math.min(100, Math.max(0, progress))}%` }}
                        />
                      </div>
                    </TableCell>
                    <TableCell>
                      {isRedeemed ? (
                        <Badge variant="secondary">Redeemed</Badge>
                      ) : canRedeem ? (
                        <Badge className="bg-amber-500 text-white hover:bg-amber-500">Ready to Redeem</Badge>
                      ) : (
                        <Badge variant="outline">Active</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setActiveKioskData({ customer, card, template: campaign })}
                          disabled={mutationBusy}
                        >
                          Open Kiosk
                        </Button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" disabled={mutationBusy}>
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>Manage Card</DropdownMenuLabel>
                            <DropdownMenuItem onClick={() => openPublicLink(card.uniqueId)}>
                              <ExternalLink className="mr-2 h-4 w-4" /> Public Link
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            {!isStaff && (
                              <DropdownMenuItem
                                className="text-red-600"
                                onClick={() => handleRevokeCard(customer.id, card.id)}
                              >
                                <Trash className="mr-2 h-4 w-4" /> Revoke
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </div>
  );
};
