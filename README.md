# RemitInvest: Automated Remittance Investment Protocol on Stacks

## Overview

RemitInvest is a Web3 protocol built on the Stacks blockchain using Clarity smart contracts. It addresses key real-world problems in the global remittance industry, which handles over $800 billion annually (primarily from migrant workers to their home countries). Challenges include:

- **High fees and slow processing**: Traditional remittance services charge 6-7% fees and take days to settle, eroding value for recipients in developing economies.
- **Lack of financial inclusion and wealth-building tools**: Recipients often keep funds in low-yield savings or spend them immediately, missing opportunities for automated investing in tokenized real-world assets (RWAs) like stablecoins, tokenized real estate, or yield-bearing DeFi tokens.
- **Volatility and risk mismanagement**: Without automated rules, users can't easily allocate portions to low-risk assets during economic uncertainty.

RemitInvest solves these by enabling **automatic investment of a user-defined portion of incoming remittances into tokenized assets** via programmable rules. Senders transfer STX (Stacks' native token) or SIP-010 tokens as remittances to a recipient's smart contract wallet. Upon receipt, the protocol evaluates user-defined rules (e.g., "Invest 20% in USDC if amount > 100 STX; hold rest in sBTC for yield") and executes investments atomically on-chain.

Key features:
- **Decentralized and trustless**: No intermediaries; all logic on-chain.
- **Customizable rules**: Recipients define investment strategies (e.g., risk thresholds, asset types, triggers like market prices via oracles).
- **Tokenized assets integration**: Supports SIP-010 tokens representing RWAs (e.g., tokenized bonds, real estate fractions).
- **Financial inclusion**: Lowers effective costs to near-zero fees (just Stacks network gas), enables micro-investments, and promotes long-term wealth for underserved populations.
- **Security**: Uses Clarity's formal verification for safe contract interactions; includes timelocks and multi-sig for withdrawals.

The protocol involves **6 core Clarity smart contracts** for robustness:
1. **RemittanceReceiver**: Handles inbound transfers, escrows funds, and triggers rule evaluation.
2. **RuleManager**: Stores and updates user-defined investment rules (e.g., as traits or maps).
3. **InvestmentExecutor**: Evaluates rules and routes funds to approved tokenized assets.
4. **AssetVault**: A secure vault for holding invested tokens, with yield accrual and redemption.
5. **OracleIntegrator**: Fetches external data (e.g., asset prices) via Stacks' oracle adapters for rule triggers.
6. **GovernanceProxy**: Allows protocol upgrades and dispute resolution via DAO voting.

This setup ensures modularity: Rules can be updated off-chain and committed on-chain, investments are atomic to prevent partial failures, and vaults support composability with other Stacks DeFi protocols.

## Real-World Impact

- **Economic empowerment**: Recipients in regions like Latin America or Southeast Asia (major remittance corridors) can auto-invest in stable, tokenized assets, hedging against inflation and building passive income.
- **Scalability**: Leverages Stacks' Bitcoin-anchored security for finality, making it suitable for high-value remittances.
- **Interoperability**: Integrates with Bitcoin L2 for sBTC exposure or cross-chain bridges for RWAs from Ethereum/Polygon.
- **Sustainability**: Reduces remittance poverty traps by automating savings, potentially increasing household wealth by 10-20% via compounded yields.

## Architecture

### High-Level Flow
1. Sender transfers STX/tokens to recipient's RemittanceReceiver contract address.
2. RemittanceReceiver escrows funds and emits an event to trigger RuleManager.
3. RuleManager loads user rules (e.g., percentage to invest, asset whitelist, conditions like "if USD price > $X").
4. InvestmentExecutor uses OracleIntegrator for data, then transfers portions to AssetVault or external contracts.
5. Remaining funds are released to recipient's wallet; invested portions accrue in AssetVault.
6. GovernanceProxy handles upgrades (e.g., adding new asset types) via on-chain proposals.

### Smart Contracts (Clarity Implementation Notes)
All contracts are written in Clarity 1.x, deployable via Clarinet or directly on mainnet/testnet. Use traits for composability and principal-based access control.

- **RemittanceReceiver.clar**: 
  - Functions: `receive-remittance`, `escrow-funds`, `trigger-evaluation`.
  - Maps user addresses to escrow balances; integrates with SIP-010 for token transfers.

- **RuleManager.clar**:
  - Functions: `define-rule`, `update-rule`, `get-rules`.
  - Stores rules as structured data (e.g., maps of {asset: token-contract, percentage: uint, condition: oracle-query}).

- **InvestmentExecutor.clar**:
  - Functions: `evaluate-and-invest`, `route-to-vault`.
  - Logic for conditional transfers; errors on failed conditions for safety.

- **AssetVault.clar**:
  - Functions: `deposit-asset`, `withdraw-with-timelock`, `accrue-yield`.
  - Supports multiple SIP-010 tokens; optional integration with lending protocols like Alex or Arkadiko.

- **OracleIntegrator.clar**:
  - Functions: `fetch-price`, `validate-oracle`.
  - Relies on Stacks' Blockstack Oracle or custom adapters for off-chain data (e.g., Chainlink-like feeds).

- **GovernanceProxy.clar**:
  - Functions: `propose-upgrade`, `execute-vote`, `pause-contract`.
  - Uses SIP-010 governance tokens for voting; proxies calls to other contracts.

Contracts are designed to be "solid" with:
- **Error handling**: Custom errors for insufficient funds, invalid rules, oracle failures.
- **Access control**: Only owners/principals can update rules or withdraw.
- **Events**: Logs for remittances, investments, and yields for frontend indexing.
- **Testing**: Unit tests via Clarinet for edge cases like low balances or volatile prices.

## Prerequisites

- **Stacks Wallet**: Hiro Wallet or Leather for deployment and interactions.
- **Development Tools**:
  - Clarinet CLI for local testing.
  - Node.js for scripts (e.g., rule updates).
- **Dependencies**: SIP-010 trait for tokens; optional integration with Stacks DeFi libraries.
- **Testnet**: Deploy on Stacks testnet first; requires free faucet STX.

## Setup and Deployment

1. **Clone/Setup**:
   ```
   git clone <your-repo> remit-invest
   cd remit-invest
   npm install  # If using scripts
   ```

2. **Local Development**:
   - Run `clarinet integrate` for testing contracts.
   - Simulate remittances: Deploy contracts, mint test tokens, call `receive-remittance`.

3. **Deploy to Testnet**:
   - Edit `Clarity.toml` for testnet settings.
   - Run `clarinet deploy --testnet`.
   - Note contract addresses for frontend integration.

4. **Configure Rules**:
   - Use a dApp or CLI script to call `define-rule` on a user's behalf.
   - Example rule: Invest 10% in a stablecoin vault if remittance > 50 STX.

5. **Integration**:
   - Frontend: Build with React + Stacks.js for wallet connections and rule UIs.
   - Oracles: Set up a simple oracle contract or use existing Stacks providers.
   - Tokenized Assets: Whitelist SIP-010 contracts for RWAs (e.g., from Stacks ecosystem projects).

## Usage Example

- Recipient deploys/configures their instance (or uses a shared protocol instance).
- Sender: Transfer STX to `RemittanceReceiver` with memo for recipient ID.
- On receipt: Auto-invests per rules; recipient views portfolio in AssetVault.
- Withdrawal: Call `withdraw` after timelock, or redeem yields.

## Security Considerations

- **Audits**: Recommend third-party audit before mainnet (e.g., via Stacks ecosystem auditors).
- **Reentrancy**: Clarity's atomic execution prevents it.
- **Oracle Risks**: Use multiple sources; fallback to conservative rules.
- **Upgrades**: Proxy pattern allows safe updates without fund migration.
- **Compliance**: For RWAs, ensure KYC/AML via off-chain layers if needed.

## Roadmap

- **v1**: Core contracts and basic rules (stablecoins only).
- **v2**: Multi-asset support, yield optimization.
- **v3**: Cross-chain remittances via Bitcoin bridges; mobile app for rule setup.

## Contributing

Fork the repo, write tests, and submit PRs. Focus on Clarity best practices.

## License

MIT License. See LICENSE file.