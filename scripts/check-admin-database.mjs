import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const db = new PGlite();
await db.exec(`
create role service_role;
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql stable as 'select null::uuid';
create table app_schema_version(singleton boolean primary key, version integer, applied_at timestamptz);
create table auth.users(id uuid primary key, email text, phone text, raw_user_meta_data jsonb default '{}', created_at timestamptz default now(), last_sign_in_at timestamptz, banned_until timestamptz, email_confirmed_at timestamptz);
create table companies(id uuid primary key, user_id uuid, raison_sociale text, plan text, subscription_status text, subscription_ends_at date, trial_ends_at timestamptz, scheduled_plan text, scheduled_plan_date date, is_suspended boolean default false, lifecycle_stage text, created_at timestamptz default now(), pricing_configuration jsonb, quoted_monthly_mad numeric);
create table plan_limits(plan text primary key, label text, price_monthly integer, ocr_limit integer, storage_gb integer, dossiers_limit integer, users_limit integer, employee_limit integer, has_bank_import boolean, has_paie boolean, has_export_fiduciaire boolean, has_avoirs boolean, has_tva_edi boolean);
create table dossiers(id uuid primary key, fiduciaire_user_id uuid);
create table invoices(id uuid primary key default gen_random_uuid(), user_id uuid, dossier_id uuid, invoice_number text, created_at timestamptz default now());
create table receipts(id uuid primary key, user_id uuid, dossier_id uuid, file_name text, created_at timestamptz);
create table company_documents(id uuid primary key, user_id uuid, dossier_id uuid, name text, created_at timestamptz);
create table bank_statements(id uuid primary key, user_id uuid, company_id uuid, created_at timestamptz);
create table transactions(id uuid primary key, user_id uuid, dossier_id uuid, created_at timestamptz);
create table invoice_payments(id uuid primary key, company_id uuid, dossier_id uuid, created_at timestamptz);
create table ai_chat_calls(company_id uuid, request_id uuid, started_at timestamptz);
-- A legacy custom_requests table survives migration 041's CREATE IF NOT EXISTS.
create table custom_requests(id uuid primary key default gen_random_uuid(), email text not null, message text);
create table user_memberships(id uuid primary key, user_id uuid, company_id uuid, role_name text, status text);
`);
await db.exec(await readFile('supabase/migrations/041_admin_backoffice.sql','utf8'));
await db.exec(await readFile('supabase/migrations/072_support_tickets.sql','utf8'));
await db.exec(`
alter table subscriptions add column pricing_configuration jsonb;
alter table company_limit_overrides add column employee_limit integer, add column has_tva_edi boolean;
insert into custom_requests(email, message) values ('legacy@example.com', 'Legacy custom offer');
`);
// Use the historical schema: demo_requests did not have a status column.
await db.exec(await readFile('supabase/migrations/009_homepage_tables.sql','utf8'));
await db.exec(`alter table fiduciaire_waitlist add column request_kind text, add column status text;
insert into demo_requests(email, nom) values ('legacy@example.com', 'Legacy demo');`);
await db.exec(await readFile('supabase/migrations/138_admin_product_alignment.sql','utf8'));
assert.deepEqual((await db.query(`select email, nom, status from demo_requests`)).rows, [
  { email: 'legacy@example.com', nom: 'Legacy demo', status: 'nouveau' },
], 'existing demo requests are preserved and enter the admin queue');
await db.exec(`update demo_requests set status = 'contacté', admin_notes = 'Follow up';`);
await db.exec(await readFile('supabase/migrations/138_admin_product_alignment.sql','utf8'));
assert.deepEqual((await db.query(`select status, admin_notes from demo_requests`)).rows, [
  { status: 'contacté', admin_notes: 'Follow up' },
], 'rerunning the migration preserves demo administration data');
await db.exec(`insert into demo_requests(email) values ('new@example.com');`);
assert.equal((await db.query(`select status from demo_requests where email = 'new@example.com'`)).rows[0].status, 'nouveau');
assert.equal((await db.query(`select admin_product_report(null,null) report`)).rows[0].report.open_demos, 2);
assert.deepEqual((await db.query(`select email, message, status from custom_requests`)).rows, [
  { email: 'legacy@example.com', message: 'Legacy custom offer', status: 'nouveau' },
], 'legacy custom requests are preserved and receive an admin status');
assert.equal((await db.query(`select admin_product_report(null,null) report`)).rows[0].report.open_requests, 1);
await db.exec(`update custom_requests set status = 'finalisé';`);
await db.exec(await readFile('supabase/migrations/138_admin_product_alignment.sql','utf8'));
assert.equal((await db.query(`select status from custom_requests`)).rows[0].status, 'finalisé', 'rerunning preserves custom request status');
assert.equal((await db.query(`select admin_product_report(null,null) report`)).rows[0].report.open_requests, 0);
await db.exec(`insert into custom_requests(email) values ('new@example.com');`);
assert.equal((await db.query(`select status from custom_requests where email = 'new@example.com'`)).rows[0].status, 'nouveau');
assert.equal((await db.query(`select admin_product_report(null,null) report`)).rows[0].report.open_requests, 1);
for (const name of ['admin_product_report(timestamptz,timestamptz)', 'admin_account_activity(uuid)', 'admin_user_directory(text,text,text,integer,integer)']) {
  for (const role of ['anon','authenticated']) assert.equal((await db.query("select has_function_privilege($1,$2,'execute') allowed",[role,name])).rows[0].allowed,false);
  assert.equal((await db.query("select has_function_privilege('service_role',$1,'execute') allowed",[name])).rows[0].allowed,true);
}

const owner = '00000000-0000-4000-8000-000000000001';
const company = '00000000-0000-4000-8000-000000000002';
const quote = {version:2,packageId:'business',monthly:690,annual:6624,limits:{ocr:400,users:3,dossiers:0,storage:-1,bank:true,exports:true,avoirs:true},reason:'Catalogue'};
await db.query(`insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.com',now());`,[owner]);
await db.query(`insert into companies(id,user_id,raison_sociale,plan,subscription_status,pricing_configuration) values($1,$2,'Test','free','free',$3)`,[company,owner,JSON.stringify(quote)]);
const transition = (overrides={}) => {
 const p={status:'active',date:'2099-11-04',period:'annual',quote,plan:'business',monthly:690,amount:6624,limits:quote.limits,method:'virement',reference:'BANK-1',confirmed:false,...overrides};
 return db.query(`select admin_transition_account($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,[company,p.status,p.date,p.period,JSON.stringify(p.quote),p.plan,p.monthly,p.amount,JSON.stringify(p.limits),p.method,p.reference,p.confirmed,'admin@example.com']);
};
await transition();
assert.equal((await db.query(`select plan from companies`)).rows[0].plan,'business');
assert.equal((await db.query(`select ocr_limit from company_limit_overrides`)).rows[0].ocr_limit,400);
let report = (await db.query(`select admin_product_report(null,null) report`)).rows[0].report;
assert.equal(report.mrr,552); assert.equal(report.confirmed_payments,0); assert.equal(report.paid_contracts,1);
await db.query(`insert into invoices(user_id,invoice_number) select $1,'INV-'||g from generate_series(1,1205) g`,[owner]);
report=(await db.query(`select admin_product_report(null,null) report`)).rows[0].report;
assert.equal(report.usage.invoices,1205); assert.equal(report.active_accounts,1);
await assert.rejects(transition({limits:{...quote.limits,users:0}}));
assert.equal((await db.query(`select count(*)::int n from subscriptions`)).rows[0].n,1,'failed transition rolled back subscription history');
assert.equal((await db.query(`select plan from companies`)).rows[0].plan,'business');
await assert.rejects(transition({quote:{...quote,monthly:1}}));
await transition({confirmed:true});
assert.equal((await db.query(`select count(*)::int n from subscriptions where status='active'`)).rows[0].n,1);
report=(await db.query(`select admin_product_report(null,null) report`)).rows[0].report;
assert.equal(report.confirmed_payments,6624); assert.equal(report.mrr,552);
const historical = await db.query(`select amount_mad from subscriptions order by created_at`);
assert.equal(historical.rows[0].amount_mad,'6624');
const activity=(await db.query(`select admin_account_activity($1) report`,[company])).rows[0].report;
assert.equal(activity.activity_30,1205); assert.equal(activity.recent.length,30); assert.ok(activity.first_invoice);
await db.query(`insert into companies(id,user_id,raison_sociale,plan,subscription_status) values('00000000-0000-4000-8000-000000000003',$1,'Second company','free','free')`,[owner]);
report=(await db.query(`select admin_product_report(null,null) report`)).rows[0].report;
assert.equal(report.active_accounts,0); assert.equal(report.unattributed_events,1205);
const users=(await db.query(`select admin_user_directory('owner','','',null,0) report`)).rows[0].report;
assert.equal(users.total,1); assert.equal(users.users[0].accounts.length,2);
await transition({status:'free',date:null,amount:0,confirmed:false,limits:{ocr:0,users:1,dossiers:0,storage:0,bank:false,exports:false,avoirs:true}});
assert.equal((await db.query(`select count(*)::int n from subscriptions where status='active'`)).rows[0].n,0);
assert.equal((await db.query(`select has_bank_import from company_limit_overrides`)).rows[0].has_bank_import,false);
const legacyQuote = { audience: 'entreprise', workspaces: 1, managedDossiers: 0, accountingUsers: 1, connectedClientUsers: 0, ocrDocuments: 100, payrollEmployees: 0, aiSpaces: 0 };
await db.query('update companies set pricing_configuration=$1 where id=$2',[JSON.stringify(legacyQuote),company]);
await transition({quote:legacyQuote,plan:'entreprise',monthly:299,amount:3229,confirmed:false});
assert.equal((await db.query('select amount_mad from subscriptions where status=\'active\'')).rows[0].amount_mad,'3229');
assert.equal((await db.query('select amount_mad from subscriptions order by created_at limit 1')).rows[0].amount_mad,'6624','legacy renewal must not rewrite historical payments');
console.log('Admin migration verified: atomic activation/rollback, renewal history, free downgrade, payment distinction, 1,205-row aggregation, ambiguous attribution, multi-account directory.');
await db.close();
