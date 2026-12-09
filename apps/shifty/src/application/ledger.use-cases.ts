/**
 * Ledger read use cases (application layer). The blob repositories'
 * `listByTenant` full-load stays as-is (documented JsonRepository
 * storage); filtering/sorting/pagination/reconciliation move here from
 * the former route bodies, behavior unchanged.
 */
import type { FinancialEntry } from "../domain/financial-entry-repository.port.js";
import { byCreatedAtDesc, paginate, type PaginatedResult } from "./payment-intents.use-cases.js";
import type { ShiftyFlowContext } from "./use-case-context.js";
import type { ShiftyServices } from "./shifty-services.js";

export interface ListLedgerEntriesFilter {
  walletId?: string;
  type?: string;
  referenceType?: string;
  referenceId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export class ListLedgerEntriesUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    filter: ListLedgerEntriesFilter,
    limit: number,
    cursor: number,
    ctx: ShiftyFlowContext,
  ): Promise<PaginatedResult<FinancialEntry>> {
    let filtered = await this.services.financialEntries.listByTenant(ctx.tenantId ?? "");
    if (filter.walletId) filtered = filtered.filter((e) => e.walletId === filter.walletId);
    if (filter.type) filtered = filtered.filter((e) => e.type === filter.type);
    if (filter.referenceType) filtered = filtered.filter((e) => e.referenceType === filter.referenceType);
    if (filter.referenceId) filtered = filtered.filter((e) => e.referenceId === filter.referenceId);
    if (filter.dateFrom) filtered = filtered.filter((e) => new Date(e.createdAt) >= new Date(filter.dateFrom as string));
    if (filter.dateTo) filtered = filtered.filter((e) => new Date(e.createdAt) <= new Date(filter.dateTo as string));
    return paginate(byCreatedAtDesc(filtered), cursor, limit);
  }
}

export interface WalletBalanceView {
  walletId: string;
  ownerId: string;
  ownerType: string;
  balanceInCents: number;
  escrowBalanceInCents: number;
  currency: string;
  updatedAt: string;
}

export class GetWalletBalancesUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(
    filter: { ownerType?: string; ownerId?: string },
    ctx: ShiftyFlowContext,
  ): Promise<WalletBalanceView[]> {
    let filtered = await this.services.wallets.listByTenant(ctx.tenantId ?? "");
    if (filter.ownerType) filtered = filtered.filter((w) => w.ownerType === filter.ownerType);
    if (filter.ownerId) filtered = filtered.filter((w) => w.ownerId === filter.ownerId);
    return filtered.map((w) => ({
      walletId: w.id,
      ownerId: w.ownerId,
      ownerType: w.ownerType,
      balanceInCents: w.balanceInCents,
      escrowBalanceInCents: w.escrowBalanceInCents ?? 0,
      currency: w.currency,
      updatedAt: w.updatedAt,
    }));
  }
}

export interface LedgerDiscrepancy {
  walletId: string;
  ownerId: string;
  ownerType: string;
  actualBalance: number;
  calculatedBalance: number;
  difference: number;
}

export interface ReconcileLedgerResult {
  discrepancies: LedgerDiscrepancy[];
  summary: { totalEntries: number; totalWallets: number; balanced: boolean };
}

export class ReconcileLedgerUseCase {
  constructor(private readonly services: ShiftyServices) {}

  async execute(ctx: ShiftyFlowContext): Promise<ReconcileLedgerResult> {
    const entries = await this.services.financialEntries.listByTenant(ctx.tenantId ?? "");

    const calculatedBalances: Record<string, number> = {};
    for (const entry of entries) {
      if (!calculatedBalances[entry.walletId]) calculatedBalances[entry.walletId] = 0;
      calculatedBalances[entry.walletId] += entry.amountInCents;
    }

    const discrepancies: LedgerDiscrepancy[] = [];
    for (const [walletId, calculatedBalance] of Object.entries(calculatedBalances)) {
      const wallet = await this.services.wallets.get(walletId);
      if (wallet) {
        const actualBalance = wallet.balanceInCents + (wallet.escrowBalanceInCents ?? 0);
        if (actualBalance !== calculatedBalance) {
          discrepancies.push({
            walletId,
            ownerId: wallet.ownerId,
            ownerType: wallet.ownerType,
            actualBalance,
            calculatedBalance,
            difference: actualBalance - calculatedBalance,
          });
        }
      }
    }

    return {
      discrepancies,
      summary: {
        totalEntries: entries.length,
        // Historical quirk preserved: count() spans all tenants (blob repo).
        totalWallets: await this.services.wallets.count(),
        balanced: discrepancies.length === 0,
      },
    };
  }
}
