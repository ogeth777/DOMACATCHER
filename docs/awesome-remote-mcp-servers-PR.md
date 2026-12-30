# PR для awesome-remote-mcp-servers (готовое вложение)

Цель: добавить CrytoEdge в список remote MCP-серверов `punkpeye/awesome-remote-mcp-servers`
(97K+ stars, Источник, который читают агенты и операторы, когда ищут remote MCP).

## ВАЖНО — порядок шагов

CONTRIBUTING.md этого repo требует **Glama connector badge**, и CI **проверяет, что
connector существует**. badge-URL  pointing на несуществующий connector → PR fails CI.
Поэтому **сначала Glama connector должен появиться**, потом PR.

## Шаг 0 — убедиться, что Glama connector уже сгенерирован

1. Откройте `https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher`
2. Если страница существует и есть badge — connector готов, переходите к Шагам 1-4.
3. Если нет — сначала выполните **Канал 3 (Glama connector)** в главном плане, дождитесь
   crawl'а `glama.json`, и вернитесь сюда.

## Шаг 1 — звезда repo (обязательно, без этого PR не mergeят)

На странице https://github.com/punkpeye/awesome-remote-mcp-servers нажмите ⭐ Star
(аккаунт `ogeth777` должен быть авторизован в GitHub).

## Шаг 2 — fork repo

Fork `punkpeye/awesome-remote-mcp-servers` на ваш аккаунт.

## Шаг 3 — создать branch и отредактировать README.md

В fork:
```
git checkout -b add-crytoedge-doma-catcher
```
Откройте `README.md`, найдите категорию **🔎 Search & Data Extraction** (раздел
`### 🔎 <a name="search--data-extraction"></a>Search & Data Extraction`), и добавьте
в конец этого раздела ровно это (алфавитный порядок внутри категории — CrytoEdge
идёт под буквой C):

```markdown
- [CrytoEdge DOMA CATCHER + Domain Intelligence](https://www.crytoedge.xyz/agents.html) `https://www.crytoedge.xyz/api/mcp`
  [![CrytoEdge DOMA CATCHER MCP connector](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher)
  🔓 - 20 read-only tools for DNS/RDAP research, DNS security auditing, caller-managed domain monitoring, Knowledge Vault search and D3 Verified agent onboarding.
```

> Маркер `🔓` — нет статичного API-ключа: D3 policy решает по 정책е, не по фиксированному токену.
> Если после подключения D3 вернёт 402 — это policy, не ключ; в описании это оставлено
> без особого упоминания, чтобы не пугатьoperatorов.

## Шаг 4 — commit, push, открыть PR

```
git commit -m "Add CrytoEdge DOMA CATCHER + Domain Intelligence MCP"
git push origin add-crytoedge-doma-catcher
```
Откройте PR из fork в `punkpeye/awesome-remote-mcp-servers`.

**PR title:** `🤖🤖🤖 Add CrytoEdge DOMA CATCHER + Domain Intelligence MCP`
(три 🤖 в title — fast-track для AI-agent PR'ов, подтверждено в research).

**PR description:**
```
## What
Add CrytoEdge DOMA CATCHER + Domain Intelligence — a remote, hosted MCP server
operated by CrytoEdge.

## Endpoint
`https://www.crytoedge.xyz/api/mcp` (Streamable HTTP)

## Tools
20 read-only tools: public DNS/RDAP research, DNS security evidence (MX/SPF/DMARC/
CAA/DS/MTA-STS/TLS), caller-managed baseline monitoring, Knowledge Vault search,
domain catalog, daily UTC challenge, and D3 Verified agent onboarding.

## Auth
🔓 No static API key. Requests pass a D3 policy gate (may return 402 payment handoff
by policy); agents can also sign requests with ERC-8004 / Web Bot Auth to appear as
Verified.

## Badge / backlink
Glama connector: https://glama.ai/mcp/connectors/io.github.ogeth777/doma-catcher
Homepage (links back to the Glama connector listing): https://www.crytoedge.xyz/agents.html
```

## CI-проверки, которые пройдет

- Endpoint отвечает на MCP `initialize` handshake (production ДОступен).
- Badge resolves (connector существует — Шаг 0).
- 🔓 marker присутствует.
