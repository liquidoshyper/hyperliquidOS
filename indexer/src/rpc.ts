import { createPublicClient, http, type PublicClient } from 'viem';
import type { ChainReader, Hex, RawLog } from './types.js';

export interface RpcConfig {
  url: string;
  /** Optional `Authorization` header value, e.g. "Bearer <key>", for providers that take the key in a header. */
  authorization?: string;
}

export function makeClient(cfg: RpcConfig): PublicClient {
  return createPublicClient({
    transport: http(cfg.url, {
      retryCount: 4,
      // Dense block ranges return tens of megabytes of logs; viem's default cap is 10 MB.
      maxResponseBodySize: 256 * 1024 * 1024,
      retryDelay: 500,
      fetchOptions: cfg.authorization ? { headers: { Authorization: cfg.authorization } } : undefined,
    }),
  });
}

interface RpcLog {
  address: Hex;
  topics: Hex[];
  data: Hex;
  blockNumber: Hex;
  blockHash: Hex;
  transactionHash: Hex;
  logIndex: Hex;
  blockTimestamp?: Hex;
}

const toRaw = (l: RpcLog): RawLog => ({
  address: l.address,
  topics: l.topics as RawLog['topics'],
  data: l.data,
  blockNumber: BigInt(l.blockNumber),
  blockHash: l.blockHash,
  transactionHash: l.transactionHash,
  logIndex: Number(BigInt(l.logIndex)),
  blockTimestamp: l.blockTimestamp ? BigInt(l.blockTimestamp) : undefined,
});

/** Raw eth_getLogs, so the node's optional `blockTimestamp` field is kept. Either filter may be left out. */
export async function rawLogs(client: PublicClient, fromBlock: bigint, toBlock: bigint, filter: { address?: Hex; topics?: (Hex | Hex[] | null)[] }): Promise<RawLog[]> {
  const logs = (await client.request({
    method: 'eth_getLogs',
    params: [{ ...filter, fromBlock: `0x${fromBlock.toString(16)}`, toBlock: `0x${toBlock.toString(16)}` }],
  } as never)) as unknown as RpcLog[];
  return logs.map(toRaw);
}

/**
 * ChainReader backed by a JSON-RPC node, reading the logs emitted by `address`
 * plus whatever `extra` returns for the same range, merged in chain order.
 */
export function rpcReader(client: PublicClient, address: Hex, extra?: (fromBlock: bigint, toBlock: bigint) => Promise<RawLog[]>): ChainReader {
  return {
    getBlockNumber: () => client.getBlockNumber(),
    async getBlock(number) {
      const b = await client.getBlock({ blockNumber: number });
      return { number: b.number, hash: b.hash, parentHash: b.parentHash, timestamp: b.timestamp };
    },
    async getLogs(fromBlock, toBlock) {
      const [own, more] = await Promise.all([rawLogs(client, fromBlock, toBlock, { address }), extra ? extra(fromBlock, toBlock) : []]);
      if (!more.length) return own;
      return [...own, ...more].sort((a, b) => (a.blockNumber === b.blockNumber ? a.logIndex - b.logIndex : a.blockNumber < b.blockNumber ? -1 : 1));
    },
  };
}
