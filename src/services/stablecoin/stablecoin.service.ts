import { PaymentGateway, Transaction } from '../../types';
import { saveTransaction } from '../ledger/ledger.service';
import { recordAuditEvent } from '../audit/audit.service';

export type StableToken = 'USDC' | 'USDT' | 'PYUSD' | 'DAI' | 'EURC';

export type CryptoChain = 'POLYGON' | 'BASE' | 'ARBITRUM' | 'ETHEREUM' | 'SOLANA' | 'TRON';

export interface ChainConfig {
  id: CryptoChain;
  name: string;
  icon: string;
  nativeGasCurrency: string;
  avgGasFeeUsd: number;
  blockExplorerBase: string;
  addressRegex: RegExp;
  supportedTokens: StableToken[];
}

export const SUPPORTED_CHAINS: Record<CryptoChain, ChainConfig> = {
  POLYGON: {
    id: 'POLYGON',
    name: 'Polygon PoS',
    icon: '🟣',
    nativeGasCurrency: 'POL',
    avgGasFeeUsd: 0.02,
    blockExplorerBase: 'https://polygonscan.com/tx',
    addressRegex: /^0x[a-fA-F0-9]{40}$/,
    supportedTokens: ['USDC', 'USDT', 'DAI'],
  },
  BASE: {
    id: 'BASE',
    name: 'Base (Coinbase L2)',
    icon: '🔵',
    nativeGasCurrency: 'ETH',
    avgGasFeeUsd: 0.01,
    blockExplorerBase: 'https://basescan.org/tx',
    addressRegex: /^0x[a-fA-F0-9]{40}$/,
    supportedTokens: ['USDC', 'EURC'],
  },
  ARBITRUM: {
    id: 'ARBITRUM',
    name: 'Arbitrum One',
    icon: '🔷',
    nativeGasCurrency: 'ETH',
    avgGasFeeUsd: 0.05,
    blockExplorerBase: 'https://arbiscan.io/tx',
    addressRegex: /^0x[a-fA-F0-9]{40}$/,
    supportedTokens: ['USDC', 'USDT', 'DAI'],
  },
  SOLANA: {
    id: 'SOLANA',
    name: 'Solana High-Speed',
    icon: '🟢',
    nativeGasCurrency: 'SOL',
    avgGasFeeUsd: 0.005,
    blockExplorerBase: 'https://solscan.io/tx',
    addressRegex: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
    supportedTokens: ['USDC', 'USDT', 'PYUSD'],
  },
  ETHEREUM: {
    id: 'ETHEREUM',
    name: 'Ethereum Mainnet',
    icon: '⟠',
    nativeGasCurrency: 'ETH',
    avgGasFeeUsd: 2.50,
    blockExplorerBase: 'https://etherscan.io/tx',
    addressRegex: /^0x[a-fA-F0-9]{40}$/,
    supportedTokens: ['USDC', 'USDT', 'PYUSD', 'DAI', 'EURC'],
  },
  TRON: {
    id: 'TRON',
    name: 'Tron Network (TRC-20)',
    icon: '🔴',
    nativeGasCurrency: 'TRX',
    avgGasFeeUsd: 1.00,
    blockExplorerBase: 'https://tronscan.org/#/transaction',
    addressRegex: /^T[a-zA-Z0-9]{33}$/,
    supportedTokens: ['USDT', 'USDC'],
  },
};

export interface StableQuote {
  fromCurrency: 'BDT' | 'USD';
  fromAmount: number;
  toToken: StableToken;
  chain: CryptoChain;
  tokenAmount: number;
  exchangeRateBdtPerUsd: number;
  networkGasUsd: number;
  platformFeePercent: number;
  platformFeeUsd: number;
  netRecipientTokens: number;
}

export interface StablecoinDisbursementParams {
  walletAddress: string;
  recipientName: string;
  token: StableToken;
  chain: CryptoChain;
  amount: number;
  sourceCurrency: 'BDT' | 'USD';
  memo?: string;
  invoiceNo?: string;
  idempotencyKey?: string;
}

export interface StablecoinDisbursementResult {
  txHash: string;
  blockExplorerUrl: string;
  network: string;
  gasPaidUsd: number;
  tokensDisbursed: number;
  timestamp: string;
  transaction: Transaction;
}

/**
 * Validates wallet address against the selected chain's address format
 */
export function validateWalletAddress(address: string, chain: CryptoChain): { valid: boolean; error?: string } {
  const clean = address.trim();
  if (!clean) {
    return { valid: false, error: 'Wallet address cannot be empty' };
  }

  const config = SUPPORTED_CHAINS[chain];
  if (!config) {
    return { valid: false, error: 'Unsupported network' };
  }

  if (!config.addressRegex.test(clean)) {
    if (chain === 'SOLANA') {
      return { valid: false, error: 'Invalid Solana address: must be 32-44 base58 characters' };
    }
    if (chain === 'TRON') {
      return { valid: false, error: 'Invalid Tron address: must start with "T" (34 characters)' };
    }
    return { valid: false, error: 'Invalid EVM address: must be 42 characters starting with "0x"' };
  }

  return { valid: true };
}

/**
 * Computes live conversion quote from BDT or USD to Stablecoin tokens
 */
export function calculateStableQuote(
  fromAmount: number,
  fromCurrency: 'BDT' | 'USD',
  token: StableToken,
  chain: CryptoChain
): StableQuote {
  // Live benchmark rate: 1 USD / USDC = 123.50 BDT
  const exchangeRateBdtPerUsd = 123.50;
  
  let grossUsd = 0;
  if (fromCurrency === 'BDT') {
    grossUsd = fromAmount / exchangeRateBdtPerUsd;
  } else {
    grossUsd = fromAmount;
  }

  const chainConfig = SUPPORTED_CHAINS[chain] || SUPPORTED_CHAINS.POLYGON;
  const networkGasUsd = chainConfig.avgGasFeeUsd;
  const platformFeePercent = 0.5; // 0.5% institutional stablecoin spread
  const platformFeeUsd = Number(((grossUsd * platformFeePercent) / 100).toFixed(4));

  const netUsd = Math.max(0, grossUsd - platformFeeUsd - networkGasUsd);
  
  // Pegged 1:1 for USD stables (USDC, USDT, PYUSD, DAI). EURC is ~1.08 USD
  const tokenMultiplier = token === 'EURC' ? (1 / 1.08) : 1.0;
  const netRecipientTokens = Number((netUsd * tokenMultiplier).toFixed(4));
  const tokenAmount = Number((grossUsd * tokenMultiplier).toFixed(4));

  return {
    fromCurrency,
    fromAmount,
    toToken: token,
    chain,
    tokenAmount,
    exchangeRateBdtPerUsd,
    networkGasUsd,
    platformFeePercent,
    platformFeeUsd,
    netRecipientTokens,
  };
}

/**
 * Executes an automated Stablecoin instant payout
 */
export async function executeStablecoinDisbursement(
  params: StablecoinDisbursementParams,
  userEmail?: string
): Promise<StablecoinDisbursementResult> {
  const validation = validateWalletAddress(params.walletAddress, params.chain);
  if (!validation.valid) {
    throw new Error(validation.error || 'Invalid wallet address');
  }

  if (params.amount <= 0) {
    throw new Error('Disbursement amount must be greater than zero');
  }

  // Network roundtrip delay simulation
  await new Promise((res) => setTimeout(res, 850));

  const chainConfig = SUPPORTED_CHAINS[params.chain];
  const quote = calculateStableQuote(params.amount, params.sourceCurrency, params.token, params.chain);

  // Generate simulated realistic cryptographic transaction hash
  let txHash = '';
  if (params.chain === 'SOLANA') {
    const chars = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    let str = '';
    for (let i = 0; i < 64; i++) str += chars.charAt(Math.floor(Math.random() * chars.length));
    txHash = str;
  } else if (params.chain === 'TRON') {
    txHash = Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  } else {
    txHash = '0x' + Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  }

  const blockExplorerUrl = `${chainConfig.blockExplorerBase}/${txHash}`;
  const invoiceNo = params.invoiceNo || `STABLE-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
  const idempotencyKey = params.idempotencyKey || `stable_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const timestamp = new Date().toISOString();

  // Create ledger transaction entry (mapped under STRIPE global settlement with web3 metadata)
  const transaction: Transaction = {
    id: `tx_web3_${Date.now()}`,
    trxId: `WEB3_${txHash.slice(0, 10).toUpperCase()}`,
    invoiceNo,
    gateway: 'STRIPE', // Global foreign settlement
    type: 'DISBURSEMENT',
    amount: params.amount,
    currency: params.sourceCurrency === 'BDT' ? 'BDT' : 'USD',
    receiver: `${params.walletAddress.slice(0, 6)}...${params.walletAddress.slice(-4)} (${params.token})`,
    sender: 'PayHub Stablecoin Treasury Pool',
    status: 'COMPLETED',
    createdAt: timestamp,
    idempotencyKey,
    note: params.memo || `Web3 ${params.token} disbursement via ${chainConfig.name}`,
    gmailReceiptSent: false,
    metadata: {
      isWeb3Payout: true,
      chain: params.chain,
      token: params.token,
      tokensDisbursed: quote.netRecipientTokens,
      fullWalletAddress: params.walletAddress,
      recipientName: params.recipientName,
      txHash,
      blockExplorerUrl,
      gasPaidUsd: chainConfig.avgGasFeeUsd,
      exchangeRateBdtPerUsd: quote.exchangeRateBdtPerUsd,
    },
  };

  saveTransaction(transaction);

  // Record audit log
  recordAuditEvent({
    category: 'DISBURSEMENT',
    action: 'WEB3_STABLECOIN_DISBURSED',
    status: 'SUCCESS',
    severity: 'INFO',
    targetResource: `${params.chain}:${txHash.slice(0, 12)}`,
    actor: {
      email: userEmail || 'treasury@payhub.internal',
      role: 'FINANCE_OPERATOR',
    },
    details: {
      chain: params.chain,
      token: params.token,
      tokensDisbursed: quote.netRecipientTokens,
      wallet: params.walletAddress,
      txHash,
      invoiceNo,
    },
  });

  return {
    txHash,
    blockExplorerUrl,
    network: chainConfig.name,
    gasPaidUsd: chainConfig.avgGasFeeUsd,
    tokensDisbursed: quote.netRecipientTokens,
    timestamp,
    transaction,
  };
}
