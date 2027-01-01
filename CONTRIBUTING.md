# Contributing to SubDNS

First off, thanks for taking the time to contribute! 🎉

## Code of Conduct

This project and everyone participating in it is governed by our [Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code.

## How to Contribute

### Reporting Bugs

1. Check if the bug has already been reported in [Issues](https://github.com/prince-m2hgamerz/subdns/issues)
2. If not, create a new issue using the **Bug Report** template
3. Include:
   - Clear title and description
   - Steps to reproduce
   - Expected vs actual behavior
   - Screenshots if applicable
   - Environment details (OS, browser, CLI version)

### Suggesting Features

1. Check [Issues](https://github.com/prince-m2hgamerz/subdns/issues) for existing feature requests
2. Create a new issue using the **Feature Request** template
3. Describe:
   - What problem this solves
   - How it should work
   - Alternatives you've considered

### Pull Requests

1. **Fork** the repository
2. **Clone** your fork:
   ```bash
   git clone https://github.com/prince-m2hgamerz/subdns.git
   cd subdns
   ```
3. **Install dependencies:**
   ```bash
   npm install
   ```
4. **Create a branch:**
   ```bash
   git checkout -b feat/your-feature-name
   ```
   Branch naming: `feat/`, `fix/`, `docs/`, `refactor/`, `chore/`
5. **Make your changes**
6. **Run tests:**
   ```bash
   npm run lint
   npm run typecheck
   ```
7. **Commit** using conventional commits:
   ```
   feat: add bulk subdomain creation
   fix: resolve memory leak in DNS watcher
   docs: update API reference
   ```
8. **Push** and open a Pull Request

### PR Requirements

- [ ] Code follows the existing style
- [ ] Tests pass (`npm run lint && npm run typecheck`)
- [ ] PR description clearly describes the change
- [ ] Related issue is linked
- [ ] Documentation is updated if needed
- [ ] No API keys, secrets, or credentials committed

## Development Setup

### Prerequisites

- **Node.js** 20+
- **PostgreSQL** 16+ (or Supabase project)
- **Cloudflare** account (API Email + Global API Key or API Token + Zone ID)
- **(Optional)** Upstash Redis for shared rate limiting & caching (falls back to in-memory locally)

### Local Setup

1. Clone and install:
   ```bash
   git clone https://github.com/prince-m2hgamerz/subdns.git
   cd subdns
   npm install
   ```

2. Copy environment variables:
   ```bash
   cp .env.example .env.local
   ```

3. Fill in `.env.local` (minimum required to run locally):
   ```env
   SUPABASE_URL=https://your-project.supabase.co
   SUPABASE_SERVICE_ROLE=your-service-role-key
   NEXTAUTH_URL=http://localhost:3000
   NEXTAUTH_SECRET=your-secret
   CLOUDFLARE_API_EMAIL=your-email
   CLOUDFLARE_API_KEY=your-key
   CLOUDFLARE_ZONE_ID=your-zone
   ```

4. Apply the SQL migrations from `supabase/migrations/` and `data/migrations/` (`001`–`020`) to your PostgreSQL / Supabase database.

5. Start the dev server:
   ```bash
   npm run dev
   ```

6. Visit [http://localhost:3000](http://localhost:3000)

### CLI & SDK Development

```bash
# CLI (@subdns/cli)
cd cli
npm install
npm run build
node dist/index.js --help

# TypeScript SDK (@subdns/sdk)
npm run build:sdk
```

## Project Structure

```
subdns/
├── cli/              # CLI tool (@subdns/cli)
├── packages/
│   ├── sdk/          # TypeScript SDK (@subdns/sdk)
│   ├── sdk-python/   # Python SDK
│   └── sdk-go/       # Go SDK
├── data/migrations/  # PostgreSQL SQL migrations (001-020)
├── supabase/         # Supabase SQL migrations & functions
├── docs/             # Documentation & tutorials
├── public/           # Static assets
└── src/
    ├── app/          # Next.js 16 App Router pages & REST API
    ├── components/   # React components
    ├── lib/          # Core libraries (Cloudflare, auth, limits, billing)
    └── types/        # TypeScript types
```

## Questions?

- Open a [Discussion](https://github.com/prince-m2hgamerz/subdns/discussions)
- Check the [Docs](https://subdns.m2hio.in/docs)
- File an [Issue](https://github.com/prince-m2hgamerz/subdns/issues)
