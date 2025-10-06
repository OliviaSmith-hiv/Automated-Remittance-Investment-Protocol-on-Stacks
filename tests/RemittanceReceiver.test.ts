import { describe, it, expect, beforeEach } from "vitest";
import { Buffer } from "buffer";
import { ClarityValue, cvToValue, principalCV, stringUtf8CV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_AMOUNT = 101;
const ERR_INVALID_RECIPIENT = 102;
const ERR_MAX_ESCROWS_EXCEEDED = 112;
const ERR_INVALID_ESCROW_DURATION = 113;
const ERR_INVALID_SENDER = 114;
const ERR_INVALID_TOKEN_CONTRACT = 115;
const ERR_INVALID_RULE_CONTRACT = 116;
const ERR_NO_ESCROW = 107;
const ERR_INVALID_STATUS = 111;
const ERR_INVALID_CURRENCY = 119;
const ERR_INVALID_LOCATION = 120;

interface Escrow {
  sender: string;
  recipient: string;
  amount: bigint;
  tokenContract: string | null;
  timestamp: bigint;
  status: string;
  memo: Buffer | null;
  currency: string;
  location: string;
}

type Result<T> = { ok: true; value: T } | { ok: false; value: number };

class RemittanceReceiverMock {
  state: {
    contractOwner: string;
    maxEscrows: bigint;
    escrowDuration: bigint;
    ruleContract: string | null;
    vaultContract: string | null;
    oracleContract: string | null;
    nextEscrowId: bigint;
    escrows: Map<bigint, Escrow>;
    escrowBalances: Map<string, bigint>;
    escrowTokens: Map<string, string>;
  } = {
    contractOwner: "ST1TEST",
    maxEscrows: 1000n,
    escrowDuration: 144n,
    ruleContract: null,
    vaultContract: null,
    oracleContract: null,
    nextEscrowId: 0n,
    escrows: new Map(),
    escrowBalances: new Map(),
    escrowTokens: new Map(),
  };
  blockHeight: bigint = 0n;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: bigint; from: string; to: string }> = [];
  tokenTransfers: Array<{ token: string; amount: bigint; from: string; to: string; memo: Buffer | null }> = [];
  contractCalls: Array<{ contract: string; method: string; args: any[] }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      contractOwner: "ST1TEST",
      maxEscrows: 1000n,
      escrowDuration: 144n,
      ruleContract: null,
      vaultContract: null,
      oracleContract: null,
      nextEscrowId: 0n,
      escrows: new Map(),
      escrowBalances: new Map(),
      escrowTokens: new Map(),
    };
    this.blockHeight = 0n;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
    this.tokenTransfers = [];
    this.contractCalls = [];
  }

  isOwner(): boolean {
    return this.caller === this.state.contractOwner;
  }

  setRuleContract(contract: string): Result<boolean> {
    if (!this.isOwner()) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.ruleContract = contract;
    return { ok: true, value: true };
  }

  setVaultContract(contract: string): Result<boolean> {
    if (!this.isOwner()) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.vaultContract = contract;
    return { ok: true, value: true };
  }

  setOracleContract(contract: string): Result<boolean> {
    if (!this.isOwner()) return { ok: false, value: ERR_NOT_AUTHORIZED };
    this.state.oracleContract = contract;
    return { ok: true, value: true };
  }

  setMaxEscrows(newMax: bigint): Result<boolean> {
    if (!this.isOwner()) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newMax <= 0n) return { ok: false, value: ERR_MAX_ESCROWS_EXCEEDED };
    this.state.maxEscrows = newMax;
    return { ok: true, value: true };
  }

  setEscrowDuration(newDuration: bigint): Result<boolean> {
    if (!this.isOwner()) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (newDuration <= 0n) return { ok: false, value: ERR_INVALID_ESCROW_DURATION };
    this.state.escrowDuration = newDuration;
    return { ok: true, value: true };
  }

  receiveRemittance(
    amount: bigint,
    recipient: string,
    tokenContract: string | null,
    memo: Buffer | null,
    currency: string,
    location: string
  ): Result<bigint> {
    if (this.state.nextEscrowId >= this.state.maxEscrows) return { ok: false, value: ERR_MAX_ESCROWS_EXCEEDED };
    if (amount <= 0n) return { ok: false, value: ERR_INVALID_AMOUNT };
    if (recipient === this.caller) return { ok: false, value: ERR_INVALID_RECIPIENT };
    if (this.caller === "STCONTRACT") return { ok: false, value: ERR_INVALID_SENDER };
    if (tokenContract && tokenContract === "SP000000000000000000002Q6VF78") return { ok: false, value: ERR_INVALID_TOKEN_CONTRACT };
    if (!["STX", "USD", "BTC"].includes(currency)) return { ok: false, value: ERR_INVALID_CURRENCY };
    if (location.length === 0 || location.length > 100) return { ok: false, value: ERR_INVALID_LOCATION };

    const id = this.state.nextEscrowId;
    const escrow: Escrow = {
      sender: this.caller,
      recipient,
      amount,
      tokenContract,
      timestamp: this.blockHeight,
      status: "pending",
      memo,
      currency,
      location,
    };
    this.state.escrows.set(id, escrow);
    const balanceKey = `${recipient}-${id}`;
    this.state.escrowBalances.set(balanceKey, amount);
    if (tokenContract) {
      this.state.escrowTokens.set(balanceKey, tokenContract);
      this.tokenTransfers.push({ token: tokenContract, amount, from: this.caller, to: "STCONTRACT", memo });
    } else {
      this.stxTransfers.push({ amount, from: this.caller, to: "STCONTRACT" });
    }
    this.state.nextEscrowId += 1n;

    if (!this.state.ruleContract) return { ok: false, value: ERR_INVALID_RULE_CONTRACT };
    this.contractCalls.push({ contract: this.state.ruleContract, method: "evaluate-rule", args: [id, recipient, amount] });

    return { ok: true, value: id };
  }

  triggerEvaluation(escrowId: bigint): Result<boolean> {
    const escrow = this.state.escrows.get(escrowId);
    if (!escrow) return { ok: false, value: ERR_NO_ESCROW };
    if (!["pending", "processed", "failed"].includes(escrow.status)) return { ok: false, value: ERR_INVALID_STATUS };
    if (!this.state.ruleContract) return { ok: false, value: ERR_INVALID_RULE_CONTRACT };
    this.contractCalls.push({ contract: this.state.ruleContract, method: "evaluate-rule", args: [escrowId, escrow.recipient, escrow.amount] });
    escrow.status = "processed";
    this.state.escrows.set(escrowId, escrow);
    return { ok: true, value: true };
  }

  releaseEscrow(escrowId: bigint, recipient: string): Result<boolean> {
    const escrow = this.state.escrows.get(escrowId);
    if (!escrow) return { ok: false, value: ERR_NO_ESCROW };
    if (escrow.recipient !== recipient) return { ok: false, value: ERR_NOT_AUTHORIZED };
    if (escrow.status !== "processed") return { ok: false, value: ERR_INVALID_STATUS };
    const balanceKey = `${recipient}-${escrowId}`;
    const balance = this.state.escrowBalances.get(balanceKey);
    if (!balance) return { ok: false, value: ERR_NO_ESCROW };
    if (escrow.tokenContract) {
      this.tokenTransfers.push({ token: escrow.tokenContract, amount: balance, from: "STCONTRACT", to: recipient, memo: null });
    } else {
      this.stxTransfers.push({ amount: balance, from: "STCONTRACT", to: recipient });
    }
    this.state.escrowBalances.delete(balanceKey);
    this.state.escrowTokens.delete(balanceKey);
    escrow.status = "released";
    this.state.escrows.set(escrowId, escrow);
    return { ok: true, value: true };
  }

  getEscrowCount(): Result<bigint> {
    return { ok: true, value: this.state.nextEscrowId };
  }

  getEscrow(id: bigint): Escrow | null {
    return this.state.escrows.get(id) || null;
  }
}

describe("RemittanceReceiver", () => {
  let contract: RemittanceReceiverMock;

  beforeEach(() => {
    contract = new RemittanceReceiverMock();
    contract.reset();
  });

  it("sets rule contract successfully", () => {
    const result = contract.setRuleContract("ST2RULE");
    expect(result.ok).toBe(true);
    expect((result as { ok: true; value: boolean }).value).toBe(true);
    expect(contract.state.ruleContract).toBe("ST2RULE");
  });

  it("rejects set rule contract by non-owner", () => {
    contract.caller = "ST3FAKE";
    const result = contract.setRuleContract("ST2RULE");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("receives remittance successfully with STX", () => {
    contract.setRuleContract("ST2RULE");
    const result = contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "LocationX");
    expect(result.ok).toBe(true);
    expect((result as { ok: true; value: bigint }).value).toBe(0n);
    const escrow = contract.getEscrow(0n);
    expect(escrow?.amount).toBe(100n);
    expect(escrow?.recipient).toBe("ST4RECIP");
    expect(escrow?.tokenContract).toBe(null);
    expect(contract.stxTransfers).toEqual([{ amount: 100n, from: "ST1TEST", to: "STCONTRACT" }]);
    expect(contract.contractCalls).toHaveLength(1);
  });

  it("receives remittance successfully with token", () => {
    contract.setRuleContract("ST2RULE");
    const result = contract.receiveRemittance(200n, "ST4RECIP", "ST5TOKEN", Buffer.from("memo"), "USD", "LocationY");
    expect(result.ok).toBe(true);
    expect((result as { ok: true; value: bigint }).value).toBe(0n);
    const escrow = contract.getEscrow(0n);
    expect(escrow?.amount).toBe(200n);
    expect(escrow?.tokenContract).toBe("ST5TOKEN");
    expect(contract.tokenTransfers).toEqual([{ token: "ST5TOKEN", amount: 200n, from: "ST1TEST", to: "STCONTRACT", memo: Buffer.from("memo") }]);
  });

  it("rejects receive remittance with invalid amount", () => {
    contract.setRuleContract("ST2RULE");
    const result = contract.receiveRemittance(0n, "ST4RECIP", null, null, "STX", "LocationX");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_INVALID_AMOUNT);
  });

  it("rejects receive remittance to self", () => {
    contract.setRuleContract("ST2RULE");
    const result = contract.receiveRemittance(100n, "ST1TEST", null, null, "STX", "LocationX");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_INVALID_RECIPIENT);
  });

  it("rejects receive remittance without rule contract", () => {
    const result = contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "LocationX");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_INVALID_RULE_CONTRACT);
  });

  it("triggers evaluation successfully", () => {
    contract.setRuleContract("ST2RULE");
    contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "LocationX");
    const result = contract.triggerEvaluation(0n);
    expect(result.ok).toBe(true);
    expect((result as { ok: true; value: boolean }).value).toBe(true);
    const escrow = contract.getEscrow(0n);
    expect(escrow?.status).toBe("processed");
  });

  it("rejects trigger evaluation without escrow", () => {
    contract.setRuleContract("ST2RULE");
    const result = contract.triggerEvaluation(99n);
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_NO_ESCROW);
  });

  it("releases escrow successfully with STX", () => {
    contract.setRuleContract("ST2RULE");
    contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "LocationX");
    contract.triggerEvaluation(0n);
    const result = contract.releaseEscrow(0n, "ST4RECIP");
    expect(result.ok).toBe(true);
    expect((result as { ok: true; value: boolean }).value).toBe(true);
    const escrow = contract.getEscrow(0n);
    expect(escrow?.status).toBe("released");
    expect(contract.stxTransfers).toHaveLength(2);
    expect(contract.stxTransfers[1]).toEqual({ amount: 100n, from: "STCONTRACT", to: "ST4RECIP" });
  });

  it("releases escrow successfully with token", () => {
    contract.setRuleContract("ST2RULE");
    contract.receiveRemittance(200n, "ST4RECIP", "ST5TOKEN", null, "STX", "LocationX");
    contract.triggerEvaluation(0n);
    const result = contract.releaseEscrow(0n, "ST4RECIP");
    expect(result.ok).toBe(true);
    expect((result as { ok: true; value: boolean }).value).toBe(true);
    expect(contract.tokenTransfers).toHaveLength(2);
    expect(contract.tokenTransfers[1]).toEqual({ token: "ST5TOKEN", amount: 200n, from: "STCONTRACT", to: "ST4RECIP", memo: null });
  });

  it("rejects release escrow by unauthorized", () => {
    contract.setRuleContract("ST2RULE");
    contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "LocationX");
    contract.triggerEvaluation(0n);
    const result = contract.releaseEscrow(0n, "ST3FAKE");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects release escrow before processed", () => {
    contract.setRuleContract("ST2RULE");
    contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "LocationX");
    const result = contract.releaseEscrow(0n, "ST4RECIP");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_INVALID_STATUS);
  });

  it("returns correct escrow count", () => {
    contract.setRuleContract("ST2RULE");
    contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "LocationX");
    contract.receiveRemittance(200n, "ST5RECIP", null, null, "USD", "LocationY");
    const result = contract.getEscrowCount();
    expect(result.ok).toBe(true);
    expect((result as { ok: true; value: bigint }).value).toBe(2n);
  });

  it("rejects receive remittance with invalid currency", () => {
    contract.setRuleContract("ST2RULE");
    const result = contract.receiveRemittance(100n, "ST4RECIP", null, null, "INVALID", "LocationX");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_INVALID_CURRENCY);
  });

  it("rejects receive remittance with invalid location", () => {
    contract.setRuleContract("ST2RULE");
    const result = contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_INVALID_LOCATION);
  });

  it("rejects max escrows exceeded", () => {
    contract.setRuleContract("ST2RULE");
    contract.state.maxEscrows = 1n;
    contract.receiveRemittance(100n, "ST4RECIP", null, null, "STX", "LocationX");
    const result = contract.receiveRemittance(200n, "ST5RECIP", null, null, "STX", "LocationY");
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_MAX_ESCROWS_EXCEEDED);
  });

  it("sets max escrows successfully", () => {
    const result = contract.setMaxEscrows(2000n);
    expect(result.ok).toBe(true);
    expect((result as { ok: true; value: boolean }).value).toBe(true);
    expect(contract.state.maxEscrows).toBe(2000n);
  });

  it("rejects set max escrows to zero", () => {
    const result = contract.setMaxEscrows(0n);
    expect(result.ok).toBe(false);
    expect((result as { ok: false; value: number }).value).toBe(ERR_MAX_ESCROWS_EXCEEDED);
  });
});