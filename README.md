# leenkr

Creative platform for creators, devs and founders to host all their links in one place

## Paid plans on Gumroad

Plans are sold as Gumroad memberships. Gumroad owns the money; the `subscriptions`
table owns the plan, and `account_plan()` is the only thing the app asks for it.

### One-time setup

1. Create four membership products in Gumroad, one per plan and billing period:

   | Plan    | Period | Price | billing_plans.code |
   | ------- | ------ | ----- | ------------------ |
   | Pro     | month  | $4    | pro_monthly        |
   | Pro     | year   | $48   | pro_yearly         |
   | Creator | month  | $9    | creator_monthly    |
   | Creator | year   | $108  | creator_yearly     |

2. Put each product id and its public link into the price list:

   ```sql
   update public.billing_plans
      set gumroad_product_id = 'PRODUCT_ID', gumroad_permalink = 'https://<store>.gumroad.com/l/<code>'
    where code = 'pro_monthly';
   ```

   The upgrade buttons only appear once a permalink exists. A ping whose product
   id is unknown is stored in `billing_events` and answered with `unknown_product`.

3. Set these environment variables on the host:

   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY` (secret, server only)
   - `GUMROAD_PING_SECRET` (any long random string)
   - `GUMROAD_ACCESS_TOKEN` (required; verifies each sale with the Gumroad API. Without it the ping endpoint refuses to grant a plan.)

4. In Gumroad, set the ping URL to
   `https://<your-domain>/api/gumroad?secret=<GUMROAD_PING_SECRET>`.

5. Optional, for cancellations and refunds: Gumroad sends those only through
   resource subscriptions. Create an application under Settings → Advanced,
   generate an access token, then subscribe once per event:

   ```sh
   curl -X PUT https://api.gumroad.com/v2/resource_subscriptions \
     -d "access_token=$GUMROAD_ACCESS_TOKEN" \
     -d resource_name=subscription_ended \
     --data-urlencode "post_url=https://<your-domain>/api/gumroad?secret=$GUMROAD_PING_SECRET"
   ```

   Repeat for `cancellation`, `refund` and `dispute`.

### How a purchase finds the account

The checkout link carries `?u=<user id>` and `?email=<account email>`. Gumroad
echoes the link's query parameters back in the ping as `url_params`, so the user
id is used first; the buyer email is the fallback. A purchase with a different
email and no `u=` is stored but grants no plan.

Access lasts until `subscriptions.current_period_end`. Each renewal ping extends
it by one period, so a missed cancellation webhook still expires on its own.

## Auth rate limits

The sign-in, sign-up and reset forms have a short cooldown in the browser
(`src/lib/throttle.ts`). That only protects one browser. Set the real limits in
Supabase: Authentication → Rate Limits (sign-in, sign-up and password reset),
and turn on CAPTCHA there if attacks continue.

## Two-factor authentication

Accounts can turn on an authenticator app (TOTP) in Settings → Security. The
enrolment, the sign-in code check and turning it off use Supabase Multi-Factor
Authentication (`supabase.auth.mfa`). A correct password alone does not open
the app: the session is held until the 6-digit code passes.

The database enforces the step too. `public.mfa_ok()` requires an `aal2` token
for any user with a verified TOTP factor, and a restrictive row-level policy on
each owner table plus the admin and verification functions use it. A
password-only token cannot read or write owner data through the REST API.

There are no recovery codes. If a user loses the authenticator app, remove the
factor for that user in Supabase → Authentication → Users.
