# 📖 Documentation Index — Quick Reference

**Repository:** [github.com/aknath1996/municipal-intelligence](https://github.com/aknath1996/municipal-intelligence)  
**Last Updated:** December 5, 2026  
**Status:** Eight-city DFW lead feed deployed; see the [MinLane product roadmap](./docs/PRODUCT_ROADMAP.md) for upcoming work.

> **Current starting point:** Backend code and configuration live under
> [`backend/`](./backend/). Read [`backend/README.md`](./backend/README.md)
> and [`backend/docs/METRO_PIVOT.md`](./backend/docs/METRO_PIVOT.md).
> Several links and plans below describe the original Legistar/PDF roadmap
> and should be treated as historical until updated.

---

## 🎯 START HERE

### For Everyone
→ **[DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md)** (13 KB)  
Executive summary, architecture overview, 8-week roadmap, tech stack, quick start

### For Your Role
- **ML/AI Engineer** → [MODERN_DEV_BEST_PRACTICES.md § 4](./docs/MODERN_DEV_BEST_PRACTICES.md) + [SKILL_BASED_MODULARIZATION.md § 1](./docs/SKILL_BASED_MODULARIZATION.md)
- **Backend Core** → [MODERN_DEV_BEST_PRACTICES.md § 1-2](./docs/MODERN_DEV_BEST_PRACTICES.md) + [SKILL_BASED_MODULARIZATION.md § 1](./docs/SKILL_BASED_MODULARIZATION.md)
- **Frontend** → [MODERN_DEV_BEST_PRACTICES.md § 3](./docs/MODERN_DEV_BEST_PRACTICES.md) + [UI_STRATEGY.md](./docs/UI_STRATEGY.md)
- **QA** → [TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md) + [SKILL_BASED_MODULARIZATION.md § 1](./docs/SKILL_BASED_MODULARIZATION.md)
- **PM / Leadership** → [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) + [DELIVERY_SUMMARY.md](./DELIVERY_SUMMARY.md)

---

## 📚 Documentation by Category

### Core Architecture & Design

| Document | Size | Purpose | For |
|----------|------|---------|-----|
| **[CLAUDE.md](./CLAUDE.md)** | 14 KB | Backend system prompt (constraints, guardrails, mission) | Backend + ML/AI |
| **[ARCHITECTURE.md](./docs/ARCHITECTURE.md)** | 16 KB | High-level system design, data flow, state machine | All |
| **[MODERN_DEV_BEST_PRACTICES.md](./docs/MODERN_DEV_BEST_PRACTICES.md)** | 25 KB | Hexagonal architecture, type safety, AI workflows, monitoring | All engineers |

### Modern Development Practices

| Document | Size | Purpose | For |
|----------|------|---------|-----|
| **[MODERN_DEV_BEST_PRACTICES.md](./docs/MODERN_DEV_BEST_PRACTICES.md)** | 25 KB | Architecture patterns, type-safe contracts, AI best practices | All |
| **[SKILL_BASED_MODULARIZATION.md](./docs/SKILL_BASED_MODULARIZATION.md)** | 14 KB | Team roles, code ownership, handoff protocols | All + PM |
| **[MODERN_PRACTICES_SUMMARY.md](./MODERN_PRACTICES_SUMMARY.md)** | 12 KB | Coverage matrix, next steps, documentation hierarchy | All |
| **[DELIVERY_SUMMARY.md](./DELIVERY_SUMMARY.md)** | 13 KB | Complete delivery dashboard, role-based reading guide | All |

### Backend Implementation

| Document | Size | Purpose | For |
|----------|------|---------|-----|
| **[PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md)** | 9 KB | Backend 8-week deliverables, sprint breakdown | Backend + PM |
| **[TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md)** | 20 KB | Testing pyramid, unit/integration/E2E tests, CI/CD | QA + Backend |

### Frontend Implementation

| Document | Size | Purpose | For |
|----------|------|---------|-----|
| **[UI_STRATEGY.md](./docs/UI_STRATEGY.md)** | 23 KB | Frontend tech stack, design system, component library | Frontend |
| **[UI_IMPLEMENTATION_PLAN.md](./UI_IMPLEMENTATION_PLAN.md)** | 16 KB | Frontend 8-week roadmap, week-by-week deliverables | Frontend + PM |
| **[UI_QUICK_START.md](./docs/UI_QUICK_START.md)** | 15 KB | Copy-paste starter code (components, pages, hooks) | Frontend |
| **[UI_RECOMMENDATION.md](./UI_RECOMMENDATION.md)** | 21 KB | Frontend tech stack justification (Why React 19, Next.js 15, etc.) | Frontend + PM |

### Quick Reference

| Document | Size | Purpose | For |
|----------|------|---------|-----|
| **[DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md)** | 13 KB | Executive summary, roadmap, quick start, success metrics | All |
| **[README.md](./README.md)** | 6 KB | Project overview, setup instructions | All |
| **[LAUNCH.md](./LAUNCH.md)** | 8 KB | MVP launch strategy, go-to-market | Business |

---

## 🎓 Learning Paths

### Path 1: Architecture Deep Dive (2 hours)
1. [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) — Overview (15 min)
2. [CLAUDE.md](./CLAUDE.md) — Backend constraints (20 min)
3. [ARCHITECTURE.md](./docs/ARCHITECTURE.md) — System design (25 min)
4. [MODERN_DEV_BEST_PRACTICES.md § 1](./docs/MODERN_DEV_BEST_PRACTICES.md) — Hexagonal architecture (30 min)
5. [MODERN_DEV_BEST_PRACTICES.md § 3](./docs/MODERN_DEV_BEST_PRACTICES.md) — Frontend/backend integration (30 min)

### Path 2: Backend Development (3 hours)
1. [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) — Overview (15 min)
2. [CLAUDE.md](./CLAUDE.md) — Constraints (20 min)
3. [PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md) — What to build (25 min)
4. [MODERN_DEV_BEST_PRACTICES.md § 1-2](./docs/MODERN_DEV_BEST_PRACTICES.md) — Architecture patterns (40 min)
5. [TESTING_STRATEGY.md § 1](./docs/TESTING_STRATEGY.md) — Backend testing (30 min)
6. [SKILL_BASED_MODULARIZATION.md § 1](./docs/SKILL_BASED_MODULARIZATION.md) — Your role (30 min)

### Path 3: Frontend Development (3 hours)
1. [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) — Overview (15 min)
2. [UI_STRATEGY.md](./docs/UI_STRATEGY.md) — Design system (40 min)
3. [UI_IMPLEMENTATION_PLAN.md](./UI_IMPLEMENTATION_PLAN.md) — Week-by-week roadmap (30 min)
4. [MODERN_DEV_BEST_PRACTICES.md § 3](./docs/MODERN_DEV_BEST_PRACTICES.md) — Type safety (30 min)
5. [UI_QUICK_START.md](./docs/UI_QUICK_START.md) — Starter code (30 min)
6. [SKILL_BASED_MODULARIZATION.md § 1](./docs/SKILL_BASED_MODULARIZATION.md) — Your role (15 min)

### Path 4: AI/ML Engineering (2.5 hours)
1. [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) — Overview (15 min)
2. [CLAUDE.md](./CLAUDE.md) — Constraints (20 min)
3. [MODERN_DEV_BEST_PRACTICES.md § 4](./docs/MODERN_DEV_BEST_PRACTICES.md) — AI best practices (50 min)
4. [TESTING_STRATEGY.md § 2](./docs/TESTING_STRATEGY.md) — LLM testing (20 min)
5. [SKILL_BASED_MODULARIZATION.md § 1](./docs/SKILL_BASED_MODULARIZATION.md) — Your role (20 min)

### Path 5: QA/Testing (2.5 hours)
1. [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) — Overview (15 min)
2. [TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md) — Full guide (60 min)
3. [TESTING_STRATEGY.md § 3](./docs/TESTING_STRATEGY.md) — CI/CD setup (30 min)
4. [SKILL_BASED_MODULARIZATION.md § 1](./docs/SKILL_BASED_MODULARIZATION.md) — Your role (20 min)

### Path 6: Leadership/PM (2 hours)
1. [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) — Overview (30 min)
2. [DELIVERY_SUMMARY.md](./DELIVERY_SUMMARY.md) — What was delivered (20 min)
3. [PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md) + [UI_IMPLEMENTATION_PLAN.md](./UI_IMPLEMENTATION_PLAN.md) — Roadmaps (40 min)
4. [SKILL_BASED_MODULARIZATION.md](./docs/SKILL_BASED_MODULARIZATION.md) — Team structure (30 min)

---

## 🔍 Find Answers To:

### "How do we control AI costs?"
→ [MODERN_DEV_BEST_PRACTICES.md § 4](./docs/MODERN_DEV_BEST_PRACTICES.md) (Two-stage funnel, budget tracking)

### "What's the architecture?"
→ [ARCHITECTURE.md](./docs/ARCHITECTURE.md) + [MODERN_DEV_BEST_PRACTICES.md § 1](./docs/MODERN_DEV_BEST_PRACTICES.md) (Hexagonal design)

### "How do we prevent hallucinations?"
→ [MODERN_DEV_BEST_PRACTICES.md § 4](./docs/MODERN_DEV_BEST_PRACTICES.md) (Verbatim grounding, source citations)

### "What's my role?"
→ [SKILL_BASED_MODULARIZATION.md § 1](./docs/SKILL_BASED_MODULARIZATION.md) (Team roles & code ownership)

### "How do we test this?"
→ [TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md) (Full testing pyramid)

### "What's the 8-week plan?"
→ [PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md) (Backend) + [UI_IMPLEMENTATION_PLAN.md](./UI_IMPLEMENTATION_PLAN.md) (Frontend)

### "What tech stack should we use?"
→ [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) + [UI_STRATEGY.md](./docs/UI_STRATEGY.md) + [UI_RECOMMENDATION.md](./UI_RECOMMENDATION.md)

### "How do we design components?"
→ [UI_STRATEGY.md](./docs/UI_STRATEGY.md) + [UI_QUICK_START.md](./docs/UI_QUICK_START.md)

### "How do we collaborate across teams?"
→ [SKILL_BASED_MODULARIZATION.md § 3-5](./docs/SKILL_BASED_MODULARIZATION.md) (Workflow, handoffs, communication)

### "What's the success criteria?"
→ [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) + [DELIVERY_SUMMARY.md](./DELIVERY_SUMMARY.md) (Metrics)

---

## 📊 Document Sizes & Complexity

| Document | Size | Complexity | Read Time |
|----------|------|-----------|-----------|
| DEVELOPMENT_HANDBOOK.md | 13 KB | ★☆☆☆☆ | 20 min |
| DELIVERY_SUMMARY.md | 13 KB | ★★☆☆☆ | 25 min |
| CLAUDE.md | 14 KB | ★★★☆☆ | 30 min |
| UI_QUICK_START.md | 15 KB | ★☆☆☆☆ | 20 min |
| PHASE_1_CHECKLIST.md | 9 KB | ★★☆☆☆ | 15 min |
| ARCHITECTURE.md | 16 KB | ★★★☆☆ | 35 min |
| SKILL_BASED_MODULARIZATION.md | 14 KB | ★★★☆☆ | 40 min |
| MODERN_PRACTICES_SUMMARY.md | 12 KB | ★★★☆☆ | 25 min |
| TESTING_STRATEGY.md | 20 KB | ★★★★☆ | 50 min |
| UI_RECOMMENDATION.md | 21 KB | ★★★☆☆ | 40 min |
| MODERN_DEV_BEST_PRACTICES.md | 25 KB | ★★★★★ | 60 min |
| UI_STRATEGY.md | 23 KB | ★★★★☆ | 45 min |
| UI_IMPLEMENTATION_PLAN.md | 16 KB | ★★★☆☆ | 30 min |

---

## ✅ Implementation Readiness

**Before Sprint 1 Kickoff:**
- [ ] All team members read [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md)
- [ ] Each role reads their section in [SKILL_BASED_MODULARIZATION.md](./docs/SKILL_BASED_MODULARIZATION.md)
- [ ] Backend reads [CLAUDE.md](./CLAUDE.md) + [PHASE_1_CHECKLIST.md](./docs/PHASE_1_CHECKLIST.md)
- [ ] Frontend reads [UI_STRATEGY.md](./docs/UI_STRATEGY.md) + [UI_IMPLEMENTATION_PLAN.md](./UI_IMPLEMENTATION_PLAN.md)
- [ ] QA reads [TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md)
- [ ] PM reads [DELIVERY_SUMMARY.md](./DELIVERY_SUMMARY.md)

**Before Development Begins:**
- [ ] Agree on tech stack (see [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md))
- [ ] Design domain models (see [CLAUDE.md](./CLAUDE.md))
- [ ] Design API schema (see [MODERN_DEV_BEST_PRACTICES.md § 3](./docs/MODERN_DEV_BEST_PRACTICES.md))
- [ ] Setup GitHub (branches, CI/CD, see [TESTING_STRATEGY.md § 3](./docs/TESTING_STRATEGY.md))
- [ ] Setup local dev environment (Python 3.12, Node 20, see [README.md](./README.md))

---

## 🚀 Navigation Tips

**Confused?** Start with [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) — it has an index.

**Looking for specifics?** Use the "Find Answers To" section above.

**On your first day?** Follow the learning path for your role (see Learning Paths).

**Need to review architecture?** [ARCHITECTURE.md](./docs/ARCHITECTURE.md) + [MODERN_DEV_BEST_PRACTICES.md § 1](./docs/MODERN_DEV_BEST_PRACTICES.md).

**Need code examples?** [MODERN_DEV_BEST_PRACTICES.md](./docs/MODERN_DEV_BEST_PRACTICES.md) + [UI_QUICK_START.md](./docs/UI_QUICK_START.md) + [TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md).

**Need to onboard a new team member?** Share [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) + their role's learning path.

---

## 📞 Questions?

**Q: Which file should I read first?**  
A: [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md)

**Q: I'm new to the project. Where do I start?**  
A: 1) [DEVELOPMENT_HANDBOOK.md](./DEVELOPMENT_HANDBOOK.md) 2) Your role's learning path above

**Q: I'm confused about the architecture.**  
A: Read [ARCHITECTURE.md](./docs/ARCHITECTURE.md) then [MODERN_DEV_BEST_PRACTICES.md § 1](./docs/MODERN_DEV_BEST_PRACTICES.md)

**Q: I need to understand my team responsibilities.**  
A: Read [SKILL_BASED_MODULARIZATION.md](./docs/SKILL_BASED_MODULARIZATION.md)

**Q: I want to implement something. Where's the code?**  
A: Examples in [MODERN_DEV_BEST_PRACTICES.md](./docs/MODERN_DEV_BEST_PRACTICES.md) + [TESTING_STRATEGY.md](./docs/TESTING_STRATEGY.md) + [UI_QUICK_START.md](./docs/UI_QUICK_START.md)

---

**Everything you need is here. Let's ship it. 🚀**
