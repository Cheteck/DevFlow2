export interface FinancialEntry {
  id: string;
  type: string;
  amountInCents: number;
  currency: string;
  walletId: string;
  walletOwnerType: string;
  walletOwnerId: string;
  referenceId: string;
  referenceType: string;
  tenantId: string;
  spaceId: string | null;
  description: string;
  createdAt: string;
}

export interface FinancialEntryRepositoryPort {
  append(entry: FinancialEntry): Promise<void>;
  listByTenant(tenantId: string): Promise<FinancialEntry[]>;
}