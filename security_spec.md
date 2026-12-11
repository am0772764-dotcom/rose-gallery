# Rose Gallery Security Specification

## 1. Data Invariants
1. **Order Identity & PII**: Every order belongs to an authenticated, email-verified user (`customerId == request.auth.uid`). Customer phone, city, email, and address are never readable by other customers.
2. **Terminal State Locking**: Orders in `'delivered'` or `'cancelled'` states cannot be altered by customers; only an authenticated verified admin (`am0772764@gmail.com` or `/admins/{uid}`) may transition fulfillment statuses.
3. **Catalog & Store Settings Integrity**: Only verified admins can create, update, or delete catalog products or update `storeSettings/public` (including contact phone `03708758160`).
4. **Temporal & Structural Integrity**: All `createdAt` / `updatedAt` timestamps must match `request.time`, all strings have bounded `.size()`, all document IDs match `^[a-zA-Z0-9_\-]+$`, and all writes pass strict `hasAll` + `hasOnly` allowlists.
5. **Cart Isolation**: Users can only read, write, or delete `/carts/{request.auth.uid}`.

## 2. Adversarial Payloads ("Dirty Dozen")
1. Unauthenticated order creation -> `PERMISSION_DENIED`
2. Order creation with spoofed `customerId` (`customerId != request.auth.uid`) -> `PERMISSION_DENIED`
3. Order creation with unverified email (`email_verified == false`) -> `PERMISSION_DENIED`
4. Order creation with extra shadow field (`isPaid: true`) -> `PERMISSION_DENIED`
5. Order creation with initial `status: "delivered"` instead of `"pending"` -> `PERMISSION_DENIED`
6. Order creation with forged client timestamp (`createdAt != request.time`) -> `PERMISSION_DENIED`
7. Customer reading another user's order (`get` or `list` without `customerId == uid`) -> `PERMISSION_DENIED`
8. Customer updating order `totalAmount` or `status: "confirmed"` -> `PERMISSION_DENIED`
9. Customer updating a `'delivered'` order back to `'cancelled'` -> `PERMISSION_DENIED`
10. Non-admin creating or modifying a `products/{productId}` document -> `PERMISSION_DENIED`
11. Non-admin modifying `storeSettings/public` phone number -> `PERMISSION_DENIED`
12. Cart creation with `items` exceeding 25 items or wrong `userId` -> `PERMISSION_DENIED`
