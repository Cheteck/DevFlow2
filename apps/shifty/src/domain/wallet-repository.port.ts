export interface Wallet {
  id: string;
  ownerId: string;
  ownerType: string;
  balanceInCents: number;
  currency: string;
  isEscrowEnabled: boolean;
  escrowBalanceInCents?: number;
  tenantId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WalletRepositoryPort {
  get(id: string): Promise<Wallet | undefined>;
  save(wallet: Wallet): Promise<void>;
  listByTenant(tenantId: string): Promise<Wallet[]>;
  count(): Promise<number>;
}