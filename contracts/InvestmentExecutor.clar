;; contracts/investment-executor.clar
;; InvestmentExecutor: Core rule evaluation and atomic investment routing for RemitInvest
;; Version: 1.0.0
;; Author: RemitInvest Protocol
;; License: MIT

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-RULE u101)
(define-constant VAULT-NOT-WHITELISTED u102)
(define-constant ERR-INSUFFICIENT-BALANCE u103)
(define-constant ERR-ORACLE-FAILURE u104)
(define-constant ERR-INVALID-PERCENTAGE u105)
(define-constant ERR-RULE-NOT-FOUND u106)
(define-constant ERR-EXECUTION-FAILED u107)
(define-constant ERR-INVALID-ASSET u108)
(define-constant ERR-TIMESTAMP-STALE u109)
(define-constant ERR-INVALID-CONDITION u110)
(define-constant ERR-USER-NOT-REGISTERED u111)
(define-constant ERR-MAX-RULES-EXCEEDED u112)
(define-constant ERR-INVALID-THRESHOLD u113)
(define-constant ERR-TRANSFER-FAILED u114)
(define-constant ERR-ESCROW-NOT-FOUND u115)

(define-constant MAX-RULES-PER-USER u10)
(define-constant MAX-ASSET-WHITELIST u50)
(define-constant PERCENTAGE-BASIS u10000)
(define-constant ORACLE-STALENESS-THRESHOLD u144)

(define-data-var executor-admin principal tx-sender)
(define-data-var protocol-paused bool false)
(define-data-var next-rule-id uint u0)

(define-map user-escrow principal uint)
(define-map user-rules principal (list 10 uint))
(define-map rule-definitions
  uint
  {
    owner: principal,
    asset: principal,
    percentage: uint,
    condition-type: (string-ascii 20),
    condition-value: uint,
    enabled: bool,
    created-at: uint,
    last-executed: uint
  }
)

(define-map whitelisted-vaults principal bool)
(define-map asset-oracle-map principal principal)
(define-map user-rule-count principal uint)

(define-read-only (get-escrow-balance (user principal))
  (default-to u0 (map-get? user-escrow user))
)

(define-read-only (get-user-rules (user principal))
  (default-to (list) (map-get? user-rules user))
)

(define-read-only (get-rule (rule-id uint))
  (map-get? rule-definitions rule-id)
)

(define-read-only (is-vault-whitelisted (vault principal))
  (default-to false (map-get? whitelisted-vaults vault))
)

(define-read-only (get-oracle-for-asset (asset principal))
  (map-get? asset-oracle-map asset)
)

(define-read-only (is-paused)
  (var-get protocol-paused)
)

(define-private (validate-percentage (pct uint))
  (and (> pct u0) (<= pct PERCENTAGE-BASIS))
)

(define-private (validate-condition-type (ctype (string-ascii 20)))
  (or
    (is-eq ctype "price-gt")
    (is-eq ctype "price-lt")
    (is-eq ctype "always")
    (is-eq ctype "balance-gt")
  )
)

(define-private (assert-not-paused)
  (asserts! (not (var-get protocol-paused)) (err ERR-NOT-AUTHORIZED))
)

(define-private (assert-admin)
  (asserts! (is-eq tx-sender (var-get executor-admin)) (err ERR-NOT-AUTHORIZED))
)

(define-private (assert-whitelisted-vault (vault principal))
  (asserts! (is-vault-whitelisted vault) (err VAULT-NOT-WHITELISTED))
)

(define-private (assert-valid-asset (asset principal))
  (asserts! (not (is-eq asset (as-contract tx-sender))) (err ERR-INVALID-ASSET))
)

(define-public (set-admin (new-admin principal))
  (begin
    (assert-admin)
    (var-set executor-admin new-admin)
    (ok true)
  )
)

(define-public (pause-protocol)
  (begin
    (assert-admin)
    (var-set protocol-paused true)
    (ok true)
  )
)

(define-public (unpause-protocol)
  (begin
    (assert-admin)
    (var-set protocol-paused false)
    (ok true)
  )
)

(define-public (whitelist-vault (vault principal))
  (begin
    (assert-admin)
    (assert-valid-asset vault)
    (map-set whitelisted-vaults vault true)
    (ok true)
  )
)

(define-public (remove-vault (vault principal))
  (begin
    (assert-admin)
    (map-set whitelisted-vaults vault false)
    (ok true)
  )
)

(define-public (set-asset-oracle (asset principal) (oracle principal))
  (begin
    (assert-admin)
    (assert-valid-asset asset)
    (assert-valid-asset oracle)
    (map-set asset-oracle-map asset oracle)
    (ok true)
  )
)

(define-public (deposit-escrow (amount uint))
  (let (
    (sender tx-sender)
    (current (get-escrow-balance sender))
  )
    (assert-not-paused)
    (asserts! (> amount u0) (err ERR-INSUFFICIENT-BALANCE))
    (map-set user-escrow sender (+ current amount))
    (print { event: "escrow-deposited", user: sender, amount: amount })
    (ok true)
  )
)

(define-public (create-investment-rule
  (asset principal)
  (percentage uint)
  (condition-type (string-ascii 20))
  (condition-value uint)
)
  (let (
    (user tx-sender)
    (rule-id (var-get next-rule-id))
    (rule-count (default-to u0 (map-get? user-rule-count user)))
  )
    (assert-not-paused)
    (asserts! (<= rule-count MAX-RULES-PER-USER) (err ERR-MAX-RULES-EXCEEDED))
    (assert-whitelisted-vault asset)
    (try! (validate-percentage percentage))
    (asserts! (validate-condition-type condition-type) (err ERR-INVALID-CONDITION))
    (map-set rule-definitions rule-id
      {
        owner: user,
        asset: asset,
        percentage: percentage,
        condition-type: condition-type,
        condition-value: condition-value,
        enabled: true,
        created-at: block-height,
        last-executed: u0
      }
    )
    (map-set user-rules user (unwrap! (as-max-len? (append (get-user-rules user) rule-id) u10) (err ERR-MAX-RULES-EXCEEDED)))
    (map-set user-rule-count user (+ rule-count u1))
    (var-set next-rule-id (+ rule-id u1))
    (print { event: "rule-created", rule-id: rule-id, user: user })
    (ok rule-id)
  )
)

(define-public (update-rule-status (rule-id uint) (enabled bool))
  (match (map-get? rule-definitions rule-id)
    rule
      (begin
        (asserts! (is-eq (get owner rule) tx-sender) (err ERR-NOT-AUTHORIZED))
        (map-set rule-definitions rule-id (merge rule { enabled: enabled, last-executed: block-height }))
        (ok true)
      )
    (err ERR-RULE-NOT-FOUND)
  )
)

(define-public (delete-rule (rule-id uint))
  (match (map-get? rule-definitions rule-id)
    rule
      (let ((user (get owner rule)))
        (asserts! (is-eq user tx-sender) (err ERR-NOT-AUTHORIZED))
        (map-delete rule-definitions rule-id)
        (map-set user-rules user (filter (lambda (id) (not (is-eq id rule-id))) (get-user-rules user)))
        (map-set user-rule-count user (- (default-to u0 (map-get? user-rule-count user)) u1))
        (ok true)
      )
    (err ERR-RULE-NOT-FOUND)
  )
)

(define-public (execute-investment (user principal))
  (let (
    (escrow-balance (get-escrow-balance user))
    (rules (get-user-rules user))
  )
    (assert-not-paused)
    (asserts! (> escrow-balance u0) (err ERR-INSUFFICIENT-BALANCE))
    (fold execute-rule-for-user rules (ok { remaining: escrow-balance, invested: u0, user: user }))
  )
)

(define-private (execute-rule-for-user (rule-id uint) (state (response { remaining: uint, invested: uint, user: principal } uint)))
  (match state
    success
      (match (map-get? rule-definitions rule-id)
        rule
          (if (and (get enabled rule) (condition-met? rule success))
            (let (
              (amount-to-invest (calculate-investment-amount (get remaining success) (get percentage rule)))
            )
              (match (try-invest-in-vault (get asset rule) amount-to-invest (get user success))
                invest-success
                  (ok {
                    remaining: (- (get remaining success) amount-to-invest),
                    invested: (+ (get invested success) amount-to-invest),
                    user: (get user success)
                  })
                invest-error
                  (begin
                    (print { event: "invest-failed", rule-id: rule-id, error: invest-error })
                    success
                  )
              )
            )
            success
          )
        (begin
          (print { event: "rule-skipped", rule-id: rule-id, reason: "not-found" })
          success
        )
      )
    error state
  )
)

(define-private (condition-met? (rule { owner: principal, asset: principal, percentage: uint, condition-type: (string-ascii 20), condition-value: uint, enabled: bool, created-at: uint, last-executed: uint }) (state { remaining: uint, invested: uint, user: principal }))
  (let ((ctype (get condition-type rule)))
    (cond
      ((is-eq ctype "always") true)
      ((is-eq ctype "balance-gt")
        (>= (get remaining state) (get condition-value rule)))
      ((or (is-eq ctype "price-gt") (is-eq ctype "price-lt"))
        (match (fetch-oracle-price (get asset rule))
          price (price-condition-met? ctype price (get condition-value rule))
          false
        )
      )
      (true false)
    )
  )
)

(define-private (price-condition-met? (ctype (string-ascii 20)) (price uint) (threshold uint))
  (if (is-eq ctype "price-gt")
    (> price threshold)
    (< price threshold)
  )
)

(define-private (calculate-investment-amount (balance uint) (percentage uint))
  (let ((basis-amount (/ (* balance percentage) PERCENTAGE-BASIS)))
    (if (> basis-amount balance) balance basis-amount)
  )
)

(define-private (fetch-oracle-price (asset principal))
  (match (get-oracle-for-asset asset)
    oracle
      (contract-call? oracle get-price)
    none
  )
)

(define-private (try-invest-in-vault (vault principal) (amount uint) (user principal))
  (let ((contract (as-contract tx-sender)))
    (asserts! (> amount u0) (err ERR-INSUFFICIENT-BALANCE))
    (match (contract-call? vault deposit amount user)
      success (ok amount)
      error (err error)
    )
  )
)

(define-public (release-remaining-escrow (user principal))
  (let (
    (balance (get-escrow-balance user))
  )
    (assert-not-paused)
    (asserts! (> balance u0) (err ERR-INSUFFICIENT-BALANCE))
    (map-delete user-escrow user)
    (print { event: "escrow-released", user: user, amount: balance })
    (ok balance)
  )
)

(define-public (emergency-withdraw (user principal))
  (begin
    (assert-admin)
    (match (map-get? user-escrow user)
      balance
        (begin
          (map-delete user-escrow user)
          (ok balance)
        )
      (err ERR-ESCROW-NOT-FOUND)
    )
  )
)