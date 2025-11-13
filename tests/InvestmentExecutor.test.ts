// tests/investment-executor.test.ts
import { describe, it, expect, beforeEach, vi, type Mock } from "vitest";
import { Cl, ClarityValue, uintCV, principalCV, boolCV, stringAsciiCV, someCV, noneCV, listCV, tupleCV, responseOkCV, responseErrorCV } from "@stacks/transactions";

interface Rule {
  owner: string;
  asset: string;
  percentage: bigint;
  "condition-type": string;
  "condition-value": bigint;
  enabled: boolean;
  "created-at": bigint;
  "last-executed": bigint;
}

interface ExecutionState {
  remaining: bigint;
  invested: bigint;
  user: string;
}

interface MockVault {
  deposit: Mock;
}

interface MockOracle {
  "get-price": Mock;
}

class InvestmentExecutorMock {
  state: {
    admin: string;
    paused: boolean;
    nextRuleId: bigint;
    userEscrow: Map<string, bigint>;
    userRules: Map<string, bigint[]>;
    ruleDefinitions: Map<bigint, Rule>;
    whitelistedVaults: Set<string>;
    assetOracleMap: Map<string, string>;
    userRuleCount: Map<string, bigint>;
  };
  vaults: Map<string, MockVault>;
  oracles: Map<string, MockOracle>;
  blockHeight: bigint;
  caller: string;

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      admin: "ST1ADMIN",
      paused: false,
      nextRuleId: 0n,
      userEscrow: new Map(),
      userRules: new Map(),
      ruleDefinitions: new Map(),
      whitelistedVaults: new Set(),
      assetOracleMap: new Map(),
      userRuleCount: new Map(),
    };
    this.vaults = new Map();
    this.oracles = new Map();
    this.blockHeight = 100n;
    this.caller = "ST1ADMIN";
  }

  setCaller(caller: string) {
    this.caller = caller;
  }

  setBlockHeight(height: bigint) {
    this.blockHeight = height;
  }

  setAdmin(newAdmin: string): { ok: boolean; value: boolean } {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    this.state.admin = newAdmin;
    return { ok: true, value: true };
  }

  pauseProtocol(): { ok: boolean; value: boolean } {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    this.state.paused = true;
    return { ok: true, value: true };
  }

  unpauseProtocol(): { ok: boolean; value: boolean } {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    this.state.paused = false;
    return { ok: true, value: true };
  }

  whitelistVault(vault: string): { ok: boolean; value: boolean } {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    if (vault === this.getContractAddress()) return { ok: false, value: false };
    this.state.whitelistedVaults.add(vault);
    this.vaults.set(vault, { deposit: vi.fn() });
    return { ok: true, value: true };
  }

  removeVault(vault: string): { ok: boolean; value: boolean } {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    this.state.whitelistedVaults.delete(vault);
    this.vaults.delete(vault);
    return { ok: true, value: true };
  }

  setAssetOracle(asset: string, oracle: string): { ok: boolean; value: boolean } {
    if (this.caller !== this.state.admin) return { ok: false, value: false };
    if (asset === this.getContractAddress() || oracle === this.getContractAddress()) return { ok: false, value: false };
    this.state.assetOracleMap.set(asset, oracle);
    this.oracles.set(oracle, { "get-price": vi.fn() });
    return { ok: true, value: true };
  }

  depositEscrow(amount: bigint): { ok: boolean; value: boolean } {
    if (this.state.paused) return { ok: false, value: false };
    if (amount <= 0n) return { ok: false, value: false };
    const current = this.state.userEscrow.get(this.caller) || 0n;
    this.state.userEscrow.set(this.caller, current + amount);
    return { ok: true, value: true };
  }

  createInvestmentRule(
    asset: string,
    percentage: bigint,
    conditionType: string,
    conditionValue: bigint
  ): { ok: boolean; value: bigint } | { ok: false; value: number } {
    if (this.state.paused) return { ok: false, value: 100 };
    const ruleCount = this.state.userRuleCount.get(this.caller) || 0n;
    if (ruleCount >= 10n) return { ok: false, value: 112 };
    if (!this.state.whitelistedVaults.has(asset)) return { ok: false, value: 102 };
    if (percentage <= 0n || percentage > 10000n) return { ok: false, value: 105 };
    const validTypes = ["price-gt", "price-lt", "always", "balance-gt"];
    if (!validTypes.includes(conditionType)) return { ok: false, value: 110 };

    const ruleId = this.state.nextRuleId;
    this.state.ruleDefinitions.set(ruleId, {
      owner: this.caller,
      asset,
      percentage,
      "condition-type": conditionType,
      "condition-value": conditionValue,
      enabled: true,
      "created-at": this.blockHeight,
      "last-executed": 0n,
    });
    const rules = this.state.userRules.get(this.caller) || [];
    rules.push(ruleId);
    this.state.userRules.set(this.caller, rules);
    this.state.userRuleCount.set(this.caller, ruleCount + 1n);
    this.state.nextRuleId += 1n;
    return { ok: true, value: ruleId };
  }

  updateRuleStatus(ruleId: bigint, enabled: boolean): { ok: boolean; value: boolean } | { ok: false; value: number } {
    const rule = this.state.ruleDefinitions.get(ruleId);
    if (!rule) return { ok: false, value: 106 };
    if (rule.owner !== this.caller) return { ok: false, value: 100 };
    this.state.ruleDefinitions.set(ruleId, { ...rule, enabled, "last-executed": this.blockHeight });
    return { ok: true, value: true };
  }

  deleteRule(ruleId: bigint): { ok: boolean; value: boolean } | { ok: false; value: number } {
    const rule = this.state.ruleDefinitions.get(ruleId);
    if (!rule) return { ok: false, value: 106 };
    if (rule.owner !== this.caller) return { ok: false, value: 100 };
    this.state.ruleDefinitions.delete(ruleId);
    const rules = (this.state.userRules.get(this.caller) || []).filter(id => id !== ruleId);
    this.state.userRules.set(this.caller, rules);
    const count = this.state.userRuleCount.get(this.caller) || 0n;
    this.state.userRuleCount.set(this.caller, count - 1n);
    return { ok: true, value: true };
  }

  executeInvestment(user: string): { ok: boolean; value: ExecutionState } | { ok: false; value: number } {
    if (this.state.paused) return { ok: false, value: 100 };
    const balance = this.state.userEscrow.get(user) || 0n;
    if (balance === 0n) return { ok: false, value: 103 };
    const rules = this.state.userRules.get(user) || [];
    let remaining = balance;
    let invested = 0n;

    for (const ruleId of rules) {
      const rule = this.state.ruleDefinitions.get(ruleId);
      if (!rule || !rule.enabled) continue;
      if (!this.conditionMet(rule, { remaining, invested, user })) continue;

      const amount = this.calculateInvestmentAmount(remaining, rule.percentage);
      if (amount === 0n) continue;

      const vault = this.vaults.get(rule.asset);
      if (!vault) continue;

      const investResult = vault.deposit(amount, user);
      if (investResult.ok) {
        remaining -= amount;
        invested += amount;
        rule["last-executed"] = this.blockHeight;
      }
    }

    if (invested > 0n) {
      this.state.userEscrow.set(user, remaining);
    }

    return { ok: true, value: { remaining, invested, user } };
  }

  releaseRemainingEscrow(user: string): { ok: boolean; value: bigint } | { ok: false; value: number } {
    if (this.state.paused) return { ok: false, value: 100 };
    const balance = this.state.userEscrow.get(user) || 0n;
    if (balance === 0n) return { ok: false, value: 103 };
    this.state.userEscrow.delete(user);
    return { ok: true, value: balance };
  }

  emergencyWithdraw(user: string): { ok: boolean; value: bigint } | { ok: false; value: number } {
    if (this.caller !== this.state.admin) return { ok: false, value: 100 };
    const balance = this.state.userEscrow.get(user) || 0n;
    if (balance === 0n) return { ok: false, value: 115 };
    this.state.userEscrow.delete(user);
    return { ok: true, value: balance };
  }

  private conditionMet(rule: Rule, state: ExecutionState): boolean {
    switch (rule["condition-type"]) {
      case "always":
        return true;
      case "balance-gt":
        return state.remaining >= rule["condition-value"];
      case "price-gt":
      case "price-lt":
        const oracleAddr = this.state.assetOracleMap.get(rule.asset);
        if (!oracleAddr) return false;
        const oracle = this.oracles.get(oracleAddr);
        if (!oracle) return false;
        const priceResp = oracle["get-price"]();
        if (!priceResp.ok) return false;
        const price = priceResp.value;
        return rule["condition-type"] === "price-gt" ? price > rule["condition-value"] : price < rule["condition-value"];
      default:
        return false;
    }
  }

  private calculateInvestmentAmount(balance: bigint, percentage: bigint): bigint {
    const amount = (balance * percentage) / 10000n;
    return amount > balance ? balance : amount;
  }

  private getContractAddress(): string {
    return "ST1EXECUTOR";
  }

  getEscrowBalance(user: string): bigint {
    return this.state.userEscrow.get(user) || 0n;
  }

  getUserRules(user: string): bigint[] {
    return this.state.userRules.get(user) || [];
  }

  getRule(ruleId: bigint): Rule | undefined {
    return this.state.ruleDefinitions.get(ruleId);
  }

  isVaultWhitelisted(vault: string): boolean {
    return this.state.whitelistedVaults.has(vault);
  }

  isPaused(): boolean {
    return this.state.paused;
  }
}

describe("InvestmentExecutor Core Contract", () => {
  let contract: InvestmentExecutorMock;

  beforeEach(() => {
    contract = new InvestmentExecutorMock();
    contract.reset();
  });

  it("sets and updates admin correctly", () => {
    const result = contract.setAdmin("ST2NEWADMIN");
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.state.admin).toBe("ST2NEWADMIN");
  });

  it("rejects non-admin from setting admin", () => {
    contract.setCaller("ST1USER");
    const result = contract.setAdmin("ST2NEWADMIN");
    expect(result).toEqual({ ok: false, value: false });
  });

  it("pauses and unpauses protocol", () => {
    let result = contract.pauseProtocol();
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.isPaused()).toBe(true);

    result = contract.unpauseProtocol();
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.isPaused()).toBe(false);
  });

  it("whitelists and removes vaults", () => {
    let result = contract.whitelistVault("ST1VAULT1");
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.isVaultWhitelisted("ST1VAULT1")).toBe(true);

    result = contract.removeVault("ST1VAULT1");
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.isVaultWhitelisted("ST1VAULT1")).toBe(false);
  });

  it("rejects self-referential vault whitelisting", () => {
    const result = contract.whitelistVault(contract.getContractAddress());
    expect(result).toEqual({ ok: false, value: false });
  });

  it("sets asset oracle mapping", () => {
    contract.whitelistVault("ST1VAULT1");
    const result = contract.setAssetOracle("ST1VAULT1", "ST1ORACLE1");
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.state.assetOracleMap.get("ST1VAULT1")).toBe("ST1ORACLE1");
  });

  it("deposits escrow successfully", () => {
    contract.setCaller("ST1USER");
    contract.unpauseProtocol();
    const result = contract.depositEscrow(1000n);
    expect(result).toEqual({ ok: true, value: true });
    expect(contract.getEscrowBalance("ST1USER")).toBe(1000n);
  });

  it("rejects zero or negative escrow deposit", () => {
    contract.setCaller("ST1USER");
    let result = contract.depositEscrow(0n);
    expect(result).toEqual({ ok: false, value: false });
    result = contract.depositEscrow(-50n);
    expect(result).toEqual({ ok: false, value: false });
  });

  it("creates investment rule with 'always' condition", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setCaller("ST1USER");
    const result = contract.createInvestmentRule("ST1VAULT1", 2500n, "always", 0n);
    expect(result).toEqual({ ok: true, value: 0n });
    const rule = contract.getRule(0n);
    expect(rule?.percentage).toBe(2500n);
    expect(rule?.["condition-type"]).toBe("always");
  });

  it("creates rule with price condition", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setAssetOracle("ST1VAULT1", "ST1ORACLE1");
    contract.setCaller("ST1USER");
    const result = contract.createInvestmentRule("ST1VAULT1", 5000n, "price-gt", 100n);
    expect(result).toEqual({ ok: true, value: 0n });
  });

  it("rejects rule creation when paused", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.pauseProtocol();
    contract.setCaller("ST1USER");
    const result = contract.createInvestmentRule("ST1VAULT1", 2500n, "always", 0n);
    expect(result).toEqual({ ok: false, value: 100 });
  });

  it("enforces max rules per user", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setCaller("ST1USER");
    for (let i = 0; i < 10; i++) {
      contract.createInvestmentRule("ST1VAULT1", 1000n, "always", 0n);
    }
    const result = contract.createInvestmentRule("ST1VAULT1", 1000n, "always", 0n);
    expect(result).toEqual({ ok: false, value: 112 });
  });

  it("executes 'always' rule and invests correctly", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setCaller("ST1USER");
    const vault = contract.vaults.get("ST1VAULT1")!;
    vault.deposit.mockReturnValue({ ok: true, value: 250n });

    contract.depositEscrow(1000n);
    contract.createInvestmentRule("ST1VAULT1", 2500n, "always", 0n);
    const result = contract.executeInvestment("ST1USER");
    expect(result).toEqual({
      ok: true,
      value: { remaining: 750n, invested: 250n, user: "ST1USER" }
    });
    expect(vault.deposit).toHaveBeenCalledWith(250n, "ST1USER");
  });

  it("executes balance-gt condition correctly", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setCaller("ST1USER");
    const vault = contract.vaults.get("ST1VAULT1")!;
    vault.deposit.mockReturnValue({ ok: true, value: 600n });

    contract.depositEscrow(1000n);
    contract.createInvestmentRule("ST1VAULT1", 6000n, "balance-gt", 500n);
    const result = contract.executeInvestment("ST1USER");
    expect(result).toEqual({
      ok: true,
      value: { remaining: 400n, invested: 600n, user: "ST1USER" }
    });
  });

  it("skips rule when balance condition not met", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setCaller("ST1USER");
    contract.depositEscrow(400n);
    contract.createInvestmentRule("ST1VAULT1", 5000n, "balance-gt", 500n);
    const result = contract.executeInvestment("ST1USER");
    expect(result).toEqual({
      ok: true,
      value: { remaining: 400n, invested: 0n, user: "ST1USER" }
    });
  });

  it("executes price-gt condition when oracle price exceeds threshold", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setAssetOracle("ST1VAULT1", "ST1ORACLE1");
    const oracle = contract.oracles.get("ST1ORACLE1")!;
    oracle["get-price"].mockReturnValue({ ok: true, value: 150n });

    const vault = contract.vaults.get("ST1VAULT1")!;
    vault.deposit.mockReturnValue({ ok: true, value: 300n });

    contract.setCaller("ST1USER");
    contract.depositEscrow(1000n);
    contract.createInvestmentRule("ST1VAULT1", 3000n, "price-gt", 120n);
    const result = contract.executeInvestment("ST1USER");
    expect(result).toEqual({
      ok: true,
      value: { remaining: 700n, invested: 300n, user: "ST1USER" }
    });
  });

  it("skips price-lt rule when price is above threshold", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setAssetOracle("ST1VAULT1", "ST1ORACLE1");
    const oracle = contract.oracles.get("ST1ORACLE1")!;
    oracle["get-price"].mockReturnValue({ ok: true, value: 200n });

    contract.setCaller("ST1USER");
    contract.depositEscrow(1000n);
    contract.createInvestmentRule("ST1VAULT1", 4000n, "price-lt", 150n);
    const result = contract.executeInvestment("ST1USER");
    expect(result).toEqual({
      ok: true,
      value: { remaining: 1000n, invested: 0n, user: "ST1USER" }
    });
  });

  it("updates rule status and skips disabled rules", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setCaller("ST1USER");
    contract.depositEscrow(1000n);
    const createResult = contract.createInvestmentRule("ST1VAULT1", 5000n, "always", 0n);
    const ruleId = (createResult as { ok: true; value: bigint }).value;

    contract.updateRuleStatus(ruleId, false);
    const result = contract.executeInvestment("ST1USER");
    expect(result).toEqual({
      ok: true,
      value: { remaining: 1000n, invested: 0n, user: "ST1USER" }
    });
  });

  it("deletes rule successfully", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setCaller("ST1USER");
    const result = contract.createInvestmentRule("ST1VAULT1", 3000n, "always", 0n);
    const ruleId = (result as { ok: true; value: bigint }).value;
    const deleteResult = contract.deleteRule(ruleId);
    expect(deleteResult).toEqual({ ok: true, value: true });
    expect(contract.getRule(ruleId)).toBeUndefined();
  });

  it("releases remaining escrow after investment", () => {
    contract.whitelistVault("ST1VAULT1");
    contract.setCaller("ST1USER");
    const vault = contract.vaults.get("ST1VAULT1")!;
    vault.deposit.mockReturnValue({ ok: true, value: 300n });
    contract.depositEscrow(1000n);
    contract.createInvestmentRule("ST1VAULT1", 3000n, "always", 0n);
    contract.executeInvestment("ST1USER");
    const result = contract.releaseRemainingEscrow("ST1USER");
    expect(result).toEqual({ ok: true, value: 700n });
  });

  it("handles emergency withdraw by admin", () => {
    contract.setCaller("ST1USER");
    contract.depositEscrow(500n);
    contract.setCaller("ST1ADMIN");
    const result = contract.emergencyWithdraw("ST1USER");
    expect(result).toEqual({ ok: true, value: 500n });
  });

  it("rejects emergency withdraw for non-existent escrow", () => {
    contract.setCaller("ST1ADMIN");
    const result = contract.emergencyWithdraw("ST1UNKNOWN");
    expect(result).toEqual({ ok: false, value: 115 });
  });
});