# Ticket War EC2 Security Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a production-ready Ticket War web application (concert & cinema ticketing) deployed on AWS EC2 behind Nginx, complete with vulnerable vs. hardened Nginx configurations and automated flood-testing scripts for Tugas Besar Komputasi Awan (Topik C: Ketersediaan).

**Architecture:** A Node.js + Express backend with SQLite (`better-sqlite3`) for atomic ticket inventory management, serving a modern, responsive frontend designed with Mobbin patterns and UI/UX Pro Max tokens. Nginx acts as the reverse proxy on EC2, with two switchable configs (`vulnerable.conf` without rate limiting, and `hardened.conf` with `limit_req_zone` + `limit_conn`) to demonstrate Before vs. After security testing.

**Tech Stack:** Node.js, Express, `better-sqlite3`, HTML/CSS/JS (Tailwind CSS / custom design tokens from UI/UX Pro Max), Nginx, `k6` (or Node.js load/flood script).

**Spec:** `docs/superpowers/specs/2026-12-15-ticket-war-ec2-design.md`

## Global Constraints
- Must run cleanly on 1 AWS EC2 Free Tier instance (`t2.micro` / `t3.micro`, Ubuntu 22.04/24.04).
- No paid AWS services (no ALB, no AWS WAF).
- Ticket stock decrement must be atomic (no negative stock / overselling).
- Frontend must be production-ready, responsive, and designed using Mobbin + UI/UX Pro Max.

## Review Focus
- Concurrent `POST /api/tickets/buy` requests when stock = 1 must never result in negative stock.
- Invalid `eventId`, `tierId`, or `quantity <= 0` must return `400` cleanly without crashing.
- Nginx `hardened.conf` must return `429 Too Many Requests` on flood while allowing normal users to browse and buy tickets.
- `GET /api/health` must return `200 OK` with DB connectivity status.
- E-ticket lookup by `bookingCode` must return `404` for unknown codes.

---

### Task 1: Project Scaffolding & SQLite Database Setup

**Files:**
- Create: `package.json`
- Create: `src/db/database.js`
- Create: `src/db/seed.js`

- [ ] **Step 1:** Initialize `package.json` with `express`, `better-sqlite3`, `cors`, `helmet`, and `supertest` (devDependency for testing).
- [ ] **Step 2:** Create `src/db/database.js` to initialize SQLite tables (`events`, `ticket_tiers`, `orders`) with foreign keys and WAL mode enabled.
- [ ] **Step 3:** Create `src/db/seed.js` to populate realistic concert & cinema events (e.g., *Coldplay Jakarta*, *Dune: Part Three IMAX*, *Java Jazz Festival*) with multiple tiers (`VIP`, `Regular`, `Festival`) and initial stock.
- [ ] **Step 4:** Verify DB initialization and seeding run without errors.

---

### Task 2: Backend API & Atomic Ticket Purchase (TDD)

**Files:**
- Create: `src/app.js`
- Create: `src/routes/events.js`
- Create: `src/routes/tickets.js`
- Create: `src/server.js`
- Test: `tests/api.test.js`

- [ ] **Step 1:** Write failing tests in `tests/api.test.js` for:
  - `GET /api/health`
  - `GET /api/events` & `GET /api/events/:id`
  - `POST /api/tickets/buy` (success, insufficient stock -> 409, invalid input -> 400)
  - `GET /api/orders/:bookingCode` (found -> 200, not found -> 404)
- [ ] **Step 2:** Run `node --test tests/api.test.js` and verify tests fail.
- [ ] **Step 3:** Implement `src/app.js`, `src/routes/events.js`, `src/routes/tickets.js` (using SQLite `db.transaction()` for atomic stock check + decrement + order creation), and `src/server.js`.
- [ ] **Step 4:** Run `node --test tests/api.test.js` and verify all tests pass.

---

### Task 3: Production-Ready Frontend (Mobbin + UI/UX Pro Max)

**Files:**
- Create: `public/index.html`
- Create: `public/css/styles.css`
- Create: `public/js/app.js`

- [ ] **Step 1:** Consult Mobbin (`best-practices` + `search`) for real-world event ticketing / concert booking UI patterns.
- [ ] **Step 2:** Consult `ui-ux-pro-max` for color palette, typography, spacing, and component styling.
- [ ] **Step 3:** Build `public/index.html`, `public/css/styles.css`, and `public/js/app.js` with:
  - Hero section with live *Ticket War* countdown timer
  - Search & category filter (All, Concert, Cinema)
  - Event cards with real-time remaining ticket badges
  - Interactive Ticket Tier Selection & Checkout Modal
  - E-Ticket / Booking Confirmation view with unique booking code & "My Tickets" lookup
- [ ] **Step 4:** Verify frontend loads cleanly from Express (`GET /`) and all interactive flows work against the API.

---

### Task 4: Nginx Configurations & EC2 Deployment Guide

**Files:**
- Create: `nginx/vulnerable.conf`
- Create: `nginx/hardened.conf`
- Create: `docs/ec2-deployment-guide.md`

- [ ] **Step 1:** Create `nginx/vulnerable.conf` (standard `proxy_pass` to `127.0.0.1:3000` with no rate limiting).
- [ ] **Step 2:** Create `nginx/hardened.conf` (`limit_req_zone` at `10r/s` with `burst=20 nodelay`, `limit_req_status 429`, `limit_conn_zone` at `10` concurrent connections per IP).
- [ ] **Step 3:** Write `docs/ec2-deployment-guide.md` with step-by-step Ubuntu EC2 setup, PM2/systemd service, switching between `vulnerable.conf` and `hardened.conf`, and `fail2ban` setup.

---

### Task 5: Security Flood Testing Scripts & Verification

**Files:**
- Create: `tests/flood-test.js`
- Create: `tests/k6-flood.js`

- [ ] **Step 1:** Create `tests/k6-flood.js` (for `k6 run`) and `tests/flood-test.js` (zero-dependency Node.js concurrent flood script so it works anywhere without extra installs).
- [ ] **Step 2:** Run `tests/flood-test.js` against local server to verify it reports total requests, `200`/`201` count, `429` count, `5xx`/error count, and avg/p95 latency.
- [ ] **Step 3:** Run `node --test tests/api.test.js` as final verification.
