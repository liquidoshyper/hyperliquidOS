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
      retryDelay: 500,
      fetchOptions: cfg.authorization ? { headers: { Authorization: cfg.authorization } } : undefined,
    }),
  });
}

/** ChainReader backed by a JSON-RPC node, reading only logs emitted by `address`. */
export function rpcReader(client: PublicClient, address: Hex): ChainReader {
  return {
    getBlockNumber: () => client.getBlockNumber(),
    async getBlock(number) {
      const b = await client.getBlock({ blockNumber: number });
      return { number: b.number, hash: b.hash, parentHash: b.parentHash, timestamp: b.timestamp };
    },
    async getLogs(fromBlock, toBlock) {
      const logs = await client.getLogs({ address, fromBlock, toBlock });
      return logs.map(
        (l): RawLog => ({
          address: l.address,
          topics: l.topics as RawLog['topics'],
          data: l.data,
          blockNumber: l.blockNumber!,
          blockHash: l.blockHash!,
          transactionHash: l.transactionHash!,
          logIndex: l.logIndex!,
        }),
      );
    },
  };
}
