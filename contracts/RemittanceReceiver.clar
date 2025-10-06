(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INVALID-AMOUNT u101)
(define-constant ERR-INVALID-RECIPIENT u102)
(define-constant ERR-INVALID-TOKEN u103)
(define-constant ERR-ESCROW-FAILED u104)
(define-constant ERR-TRIGGER-FAILED u105)
(define-constant ERR-ALREADY-ESCROWED u106)
(define-constant ERR-NO-ESCROW u107)
(define-constant ERR-INVALID-TIMESTAMP u108)
(define-constant ERR-TRANSFER-FAILED u109)
(define-constant ERR-INVALID-MEMO u110)
(define-constant ERR-INVALID-STATUS u111)
(define-constant ERR-MAX-ESCROWS-EXCEEDED u112)
(define-constant ERR-INVALID-ESCROW-DURATION u113)
(define-constant ERR-INVALID-SENDER u114)
(define-constant ERR-INVALID-TOKEN-CONTRACT u115)
(define-constant ERR-INVALID-RULE-CONTRACT u116)
(define-constant ERR-INVALID-VAULT-CONTRACT u117)
(define-constant ERR-INVALID-ORACLE u118)
(define-constant ERR-INVALID-CURRENCY u119)
(define-constant ERR-INVALID-LOCATION u120)

(define-trait sip010-trait
  (
    (transfer (uint principal principal (optional (buff 34))) (response bool uint))
    (get-balance (principal) (response uint uint))
    (get-total-supply () (response uint uint))
    (get-name () (response (string-ascii 32) uint))
    (get-symbol () (response (string-ascii 32) uint))
    (get-decimals () (response uint uint))
    (get-token-uri () (response (optional (string-utf8 256)) uint))
  )
)

(define-data-var contract-owner principal tx-sender)
(define-data-var max-escrows uint u1000)
(define-data-var escrow-duration uint u144)
(define-data-var rule-contract (optional principal) none)
(define-data-var vault-contract (optional principal) none)
(define-data-var oracle-contract (optional principal) none)
(define-data-var next-escrow-id uint u0)

(define-map escrows
  uint
  {
    sender: principal,
    recipient: principal,
    amount: uint,
    token-contract: (optional principal),
    timestamp: uint,
    status: (string-ascii 32),
    memo: (optional (buff 34)),
    currency: (string-utf8 20),
    location: (string-utf8 100)
  }
)

(define-map escrow-balances
  { recipient: principal, escrow-id: uint }
  uint
)

(define-map escrow-tokens
  { recipient: principal, escrow-id: uint }
  principal
)

(define-read-only (get-escrow (id uint))
  (map-get? escrows id)
)

(define-read-only (get-escrow-balance (recipient principal) (id uint))
  (map-get? escrow-balances { recipient: recipient, escrow-id: id })
)

(define-read-only (get-escrow-token (recipient principal) (id uint))
  (map-get? escrow-tokens { recipient: recipient, escrow-id: id })
)

(define-read-only (get-contract-owner)
  (ok (var-get contract-owner))
)

(define-read-only (get-rule-contract)
  (ok (var-get rule-contract))
)

(define-read-only (get-vault-contract)
  (ok (var-get vault-contract))
)

(define-read-only (get-oracle-contract)
  (ok (var-get oracle-contract))
)

(define-private (validate-amount (amount uint))
  (if (> amount u0)
    (ok true)
    (err ERR-INVALID-AMOUNT))
)

(define-private (validate-recipient (recipient principal))
  (if (not (is-eq recipient tx-sender))
    (ok true)
    (err ERR-INVALID-RECIPIENT))
)

(define-private (validate-sender (sender principal))
  (if (not (is-eq sender (as-contract tx-sender)))
    (ok true)
    (err ERR-INVALID-SENDER))
)

(define-private (validate-token-contract (token (optional principal)))
  (match token
    t (if (is-eq t 'SP000000000000000000002Q6VF78)
        (err ERR-INVALID-TOKEN-CONTRACT)
        (ok true))
    (ok true))
)

(define-private (validate-memo (memo (optional (buff 34))))
  (ok true)
)

(define-private (validate-timestamp (ts uint))
  (if (>= ts block-height)
    (ok true)
    (err ERR-INVALID-TIMESTAMP))
)

(define-private (validate-status (status (string-ascii 32)))
  (if (or (is-eq status "pending") (is-eq status "processed") (is-eq status "failed"))
    (ok true)
    (err ERR-INVALID-STATUS))
)

(define-private (validate-currency (cur (string-utf8 20)))
  (if (or (is-eq cur "STX") (is-eq cur "USD") (is-eq cur "BTC"))
    (ok true)
    (err ERR-INVALID-CURRENCY))
)

(define-private (validate-location (loc (string-utf8 100)))
  (if (and (> (len loc) u0) (<= (len loc) u100))
    (ok true)
    (err ERR-INVALID-LOCATION))
)

(define-private (is-owner)
  (is-eq tx-sender (var-get contract-owner))
)

(define-public (set-rule-contract (contract principal))
  (begin
    (asserts! (is-owner) (err ERR-NOT-AUTHORIZED))
    (var-set rule-contract (some contract))
    (ok true)
  )
)

(define-public (set-vault-contract (contract principal))
  (begin
    (asserts! (is-owner) (err ERR-NOT-AUTHORIZED))
    (var-set vault-contract (some contract))
    (ok true)
  )
)

(define-public (set-oracle-contract (contract principal))
  (begin
    (asserts! (is-owner) (err ERR-NOT-AUTHORIZED))
    (var-set oracle-contract (some contract))
    (ok true)
  )
)

(define-public (set-max-escrows (new-max uint))
  (begin
    (asserts! (is-owner) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-max u0) (err ERR-MAX-ESCROWS-EXCEEDED))
    (var-set max-escrows new-max)
    (ok true)
  )
)

(define-public (set-escrow-duration (new-duration uint))
  (begin
    (asserts! (is-owner) (err ERR-NOT-AUTHORIZED))
    (asserts! (> new-duration u0) (err ERR-INVALID-ESCROW-DURATION))
    (var-set escrow-duration new-duration)
    (ok true)
  )
)

(define-public (receive-remittance
  (amount uint)
  (recipient principal)
  (token-contract (optional principal))
  (memo (optional (buff 34)))
  (currency (string-utf8 20))
  (location (string-utf8 100))
)
  (let (
    (next-id (var-get next-escrow-id))
    (rule-addr (var-get rule-contract))
  )
    (asserts! (< next-id (var-get max-escrows)) (err ERR-MAX-ESCROWS-EXCEEDED))
    (try! (validate-amount amount))
    (try! (validate-recipient recipient))
    (try! (validate-sender tx-sender))
    (try! (validate-token-contract token-contract))
    (try! (validate-memo memo))
    (try! (validate-currency currency))
    (try! (validate-location location))
    (match token-contract
      token
        (try! (as-contract (contract-call? (as-contract token) transfer amount tx-sender (as-contract tx-sender) memo)))
      (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
    )
    (map-set escrows next-id
      {
        sender: tx-sender,
        recipient: recipient,
        amount: amount,
        token-contract: token-contract,
        timestamp: block-height,
        status: "pending",
        memo: memo,
        currency: currency,
        location: location
      }
    )
    (map-set escrow-balances { recipient: recipient, escrow-id: next-id } amount)
    (match token-contract
      token (map-set escrow-tokens { recipient: recipient, escrow-id: next-id } token)
      false
    )
    (var-set next-escrow-id (+ next-id u1))
    (print { event: "remittance-received", id: next-id, amount: amount, recipient: recipient })
    (try! (trigger-evaluation next-id))
    (ok next-id)
  )
)

(define-private (trigger-evaluation (escrow-id uint))
  (let (
    (escrow (unwrap! (map-get? escrows escrow-id) (err ERR-NO-ESCROW)))
    (rule-addr (unwrap! (var-get rule-contract) (err ERR-INVALID-RULE-CONTRACT)))
  )
    (try! (validate-status (get status escrow)))
    (try! (as-contract (contract-call? rule-addr evaluate-rule escrow-id (get recipient escrow) (get amount escrow))))
    (map-set escrows escrow-id (merge escrow { status: "processed" }))
    (print { event: "evaluation-triggered", id: escrow-id })
    (ok true)
  )
)

(define-public (release-escrow (escrow-id uint) (recipient principal))
  (let (
    (escrow (unwrap! (map-get? escrows escrow-id) (err ERR-NO-ESCROW)))
    (balance (unwrap! (map-get? escrow-balances { recipient: recipient, escrow-id: escrow-id }) (err ERR-NO-ESCROW)))
  )
    (asserts! (is-eq (get recipient escrow) recipient) (err ERR-NOT-AUTHORIZED))
    (asserts! (is-eq (get status escrow) "processed") (err ERR-INVALID-STATUS))
    (match (get token-contract escrow)
      token
        (try! (as-contract (contract-call? (as-contract token) transfer balance (as-contract tx-sender) recipient none)))
      (try! (as-contract (stx-transfer? balance (as-contract tx-sender) recipient)))
    )
    (map-delete escrow-balances { recipient: recipient, escrow-id: escrow-id })
    (map-delete escrow-tokens { recipient: recipient, escrow-id: escrow-id })
    (map-set escrows escrow-id (merge escrow { status: "released" }))
    (print { event: "escrow-released", id: escrow-id, recipient: recipient })
    (ok true)
  )
)

(define-public (get-escrow-count)
  (ok (var-get next-escrow-id))
)