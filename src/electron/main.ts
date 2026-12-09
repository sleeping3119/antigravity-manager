import { app, BrowserWindow, ipcMain, nativeTheme, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { EnvironmentManager } from '../core';

const manager = new EnvironmentManager();

function handleIpc<Args extends unknown[], Result>(
  channel: string,
  fn: (...args: Args) => Promise<Result>,
): void {
  ipcMain.handle(channel, async (_event, ...args: unknown[]) => {
    try {
      const data = await fn(...(args as Args));
      return { ok: true, data };
    } catch (err: unknown) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  });
}

function registerIpcHandlers(): void {
  handleIpc('env:scan', () => manager.scan());
  handleIpc('env:listTransactions', () => manager.listTransactions());
  handleIpc('env:rollbackTransaction', (txId: string) => manager.rollbackTransaction(txId));
  handleIpc(
    'env:moveSkill',
    (skillDirPath: string, targetScopeId: Parameters<EnvironmentManager['moveSkill']>[1], overwrite?: boolean) =>
      manager.moveSkill(skillDirPath, targetScopeId, overwrite),
  );
  handleIpc(
    'env:disableSkillGlobally',
    (skillDirPath: string, originalScopeId: Parameters<EnvironmentManager['disableSkillGlobally']>[1]) =>
      manager.disableSkillGlobally(skillDirPath, originalScopeId),
  );
  handleIpc('env:enableSkillFromVault', (vaultId: string) => manager.enableSkillFromVault(vaultId));
  handleIpc('env:setGeminiSkillDisabled', (skillName: string, disabled: boolean) =>
    manager.setGeminiSkillDisabled(skillName, disabled),
  );
  handleIpc('env:saveSkillContent', (skillFilePath: string, rawMarkdown: string) =>
    manager.saveSkillContent(skillFilePath, rawMarkdown),
  );
  handleIpc(
    'env:createSkill',
    (input: Parameters<EnvironmentManager['createSkill']>[0]) => manager.createSkill(input),
  );
  handleIpc('env:deleteSkill', (skillDirPath: string, vaultId?: string) =>
    manager.deleteSkill(skillDirPath, vaultId),
  );
  handleIpc('env:saveInstructionFile', (filePath: string, content: string) =>
    manager.saveInstructionFile(filePath, content),
  );
  handleIpc(
    'env:createAntigravityRule',
    (input: Parameters<EnvironmentManager['createAntigravityRule']>[0]) =>
      manager.createAntigravityRule(input),
  );
  handleIpc('env:deleteAntigravityRule', (filePath: string) =>
    manager.deleteAntigravityRule(filePath),
  );
  handleIpc('env:setGeminiLoadAgentsMd', (enabled: boolean) =>
    manager.setGeminiLoadAgentsMd(enabled),
  );
  handleIpc(
    'env:setMcpServerEnabled',
    (ecosystem: 'antigravity' | 'gemini', serverName: string, enabled: boolean) =>
      manager.setMcpServerEnabled(ecosystem, serverName, enabled),
  );
  handleIpc(
    'env:upsertMcpServer',
    (
      ecosystem: 'antigravity' | 'gemini',
      input: Parameters<EnvironmentManager['upsertMcpServer']>[1],
    ) => manager.upsertMcpServer(ecosystem, input),
  );
  handleIpc('env:removeMcpServer', (ecosystem: 'antigravity' | 'gemini', serverName: string) =>
    manager.removeMcpServer(ecosystem, serverName),
  );
  handleIpc(
    'env:copyMcpServerAcrossEcosystems',
    (fromEcosystem: 'antigravity' | 'gemini', serverName: string, targetName?: string) =>
      manager.copyMcpServerAcrossEcosystems(fromEcosystem, serverName, targetName),
  );
  handleIpc(
    'env:setPluginOrExtensionEnabled',
    (ecosystem: 'antigravity-plugin' | 'gemini-extension', name: string, enabled: boolean) =>
      manager.setPluginOrExtensionEnabled(ecosystem, name, enabled),
  );
  handleIpc('env:revealInFolder', async (targetPath: string) => {
    shell.showItemInFolder(path.resolve(targetPath));
  });
}

function createWindow(): BrowserWindow {
  const isSmokeTest = process.env.AI_ENV_SMOKE_TEST === '1';
  const isDark = nativeTheme.shouldUseDarkColors;
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 640,
    minHeight: 560,
    show: !isSmokeTest,
    title: 'AI Environment Manager',
    ...(fs.existsSync(iconPath) ? { icon: iconPath } : {}),
    backgroundColor: isDark ? '#111417' : '#f7f9fc',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (isSmokeTest) {
    const errors: string[] = [];
    win.webContents.on('console-message', (_e, level, message) => {
      if (level >= 3) errors.push(message);
    });
    win.webContents.on('did-fail-load', (_e, code, desc) => {
      errors.push(`did-fail-load ${code}: ${desc}`);
    });
    win.webContents.on('did-finish-load', async () => {
      try {
        const deadline = Date.now() + 12000;
        let result: { ready: boolean; title: string; cards: number; bodyTextLen: number } = {
          ready: false,
          title: '',
          cards: 0,
          bodyTextLen: 0,
        };
        while (Date.now() < deadline) {
          result = await win.webContents.executeJavaScript(`(() => {
            const title = document.querySelector('.topbar-title')?.textContent || '';
            const cards = document.querySelectorAll('.card, .card-elevated').length;
            const textLen = (document.body.innerText || '').trim().length;
            return { ready: cards >= 4 && title === 'Overview', title, cards, bodyTextLen: textLen };
          })()`);
          if (result.ready) break;
          await new Promise((r) => setTimeout(r, 250));
        }

        // Exercise all 6 tabs, theme toggle, modal inline validation (non-mutating), and narrow layout
        const interactive = await win.webContents.executeJavaScript(`(async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const visitedTabs = [];
          const navBtns = Array.from(document.querySelectorAll('.nav-item'));
          for (const btn of navBtns) {
            btn.click();
            await wait(80);
            visitedTabs.push(document.querySelector('.topbar-title')?.textContent || '');
          }

          // Toggle theme: Light -> Dark -> Auto
          const themeSchemes = [];
          for (const label of ['Light', 'Dark', 'Auto']) {
            const btn = Array.from(document.querySelectorAll('.segmented button'))
              .find((b) => b.textContent?.trim() === label);
            btn?.click();
            await wait(40);
            themeSchemes.push(document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'));
          }

          // Open Create Skill modal on Skills tab and trigger invalid-name inline error (no disk write)
          const skillsBtn = navBtns.find((b) => b.textContent?.includes('Skills'));
          skillsBtn?.click();
          await wait(80);
          const newSkillBtn = Array.from(document.querySelectorAll('button'))
            .find((b) => b.textContent?.includes('New Skill'));
          newSkillBtn?.click();
          await wait(80);
          const dialogOpenBefore = Boolean(document.querySelector('dialog[open]'));
          const setInput = (el, val) => {
            const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
            setter?.call(el, val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
          };
          const folderEl = document.getElementById('new-skill-folder');
          const descEl = document.getElementById('new-skill-desc');
          if (folderEl && descEl) {
            setInput(folderEl, 'invalid folder name!');
            setInput(descEl, 'Test validation keeps modal open');
          }
          await wait(40);
          const createBtn = Array.from(document.querySelectorAll('dialog[open] button'))
            .find((b) => b.textContent?.trim() === 'Create Skill');
          createBtn?.click();
          await wait(160);
          const stayedOpenOnError = Boolean(document.querySelector('dialog[open]'));
          const inlineErrorText = document.querySelector('dialog[open] [role="alert"]')?.textContent || '';
          const cancelBtn = Array.from(document.querySelectorAll('dialog[open] button'))
            .find((b) => b.textContent?.trim() === 'Cancel');
          cancelBtn?.click();
          await wait(80);
          const closedAfterCancel = !document.querySelector('dialog[open]');

          // Verify single page H1 outside dialogs
          const pageH1Count = document.querySelectorAll('.app-shell h1:not(dialog h1)').length;

          // Verify Token Audit tab shows scope filter chips, accurate counts (incl. Legacy when present), & clickable inspect modal
          const tokensBtn = navBtns.find((b) => b.textContent?.includes('Token Audit'));
          tokensBtn?.click();
          await wait(80);
          const readScopeChips = () =>
            Array.from(
              document.querySelectorAll('[aria-label="Filter token items by scope"] .chip-filter'),
            );
          const scopeChips = readScopeChips();
          const tokenScopeFilterLabels = scopeChips.map((b) => b.textContent?.trim() || '');
          const parseChipCount = (label) => {
            const m = /\\((\\d+)\\)$/.exec(label);
            return m ? Number(m[1]) : 0;
          };
          const chipCountsBalanced = (() => {
            const allCount = parseChipCount(tokenScopeFilterLabels[0] || '');
            const sumOthers = tokenScopeFilterLabels
              .slice(1)
              .reduce((sum, l) => sum + parseChipCount(l), 0);
            return allCount === sumOthers;
          })();
          const sharedChip = scopeChips.find((b) => b.textContent?.startsWith('Shared'));
          const allChip = scopeChips.find((b) => b.textContent?.startsWith('All Scopes'));
          let tokenScopeFilterWorked = false;
          if (sharedChip && allChip) {
            const rowsAll = document.querySelectorAll('.data-table tbody tr').length;
            sharedChip.click();
            await wait(60);
            const sharedPressed = sharedChip.getAttribute('aria-pressed') === 'true';
            const rowsShared = document.querySelectorAll('.data-table tbody tr').length;
            const sharedExpected = parseChipCount(sharedChip.textContent?.trim() || '');
            allChip.click();
            await wait(60);
            const allPressed = allChip.getAttribute('aria-pressed') === 'true';
            tokenScopeFilterWorked =
              sharedPressed &&
              allPressed &&
              (sharedExpected === 0 ? rowsShared === 1 : rowsShared === sharedExpected) &&
              rowsAll >= rowsShared;
          }

          // Also verify every app card in Token Audit has balanced scope chip counts (catches legacy items in Antigravity IDE)
          let allAppScopeCountsBalanced = true;
          const appCards = Array.from(document.querySelectorAll('.grid-4 button.card-elevated'));
          for (const card of appCards) {
            card.click();
            await wait(40);
            const labels = readScopeChips().map((b) => b.textContent?.trim() || '');
            const allC = parseChipCount(labels[0] || '');
            const sumC = labels.slice(1).reduce((s, l) => s + parseChipCount(l), 0);
            if (allC !== sumC) allAppScopeCountsBalanced = false;
          }
          // Return to first app card with rows for inspect modal check
          const firstWithItems = appCards.find((c) => !c.textContent?.includes('· 0 items')) ?? appCards[0];
          firstWithItems?.click();
          await wait(50);

          const inspectBtn = Array.from(document.querySelectorAll('button'))
            .find((b) => b.textContent?.trim() === 'Inspect');
          let tokenModalOpened = false;
          if (inspectBtn) {
            inspectBtn.click();
            await wait(80);
            tokenModalOpened = Boolean(document.querySelector('dialog[open]'));
            const closeBtn = Array.from(document.querySelectorAll('dialog[open] button'))
              .find((b) => b.textContent?.trim() === 'Close');
            closeBtn?.click();
            await wait(60);
          }

          return {
            visitedTabs,
            themeSchemes,
            dialogOpenBefore,
            stayedOpenOnError,
            hasInlineError: inlineErrorText.length > 0,
            closedAfterCancel,
            pageH1Count,
            tokenScopeFilterLabels,
            chipCountsBalanced,
            allAppScopeCountsBalanced,
            tokenScopeFilterWorked,
            tokenModalOpened,
          };
        })()`);

        // Verify narrow-viewport responsiveness at 640x680 (minWidth) across all 6 tabs
        win.setContentSize(640, 680);
        await new Promise((r) => setTimeout(r, 250));
        const responsive = await win.webContents.executeJavaScript(`(async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms));
          const rail = document.querySelector('.nav-rail');
          const railRect = rail ? rail.getBoundingClientRect() : { width: 0 };
          const navBtns = Array.from(document.querySelectorAll('.nav-item'));
          const tabOverflows = [];
          let tokensTheadDisplay = '';
          let tokensTdDisplay = '';
          for (const btn of navBtns) {
            btn.click();
            await wait(80);
            const title = document.querySelector('.topbar-title')?.textContent || '';
            const mainEl = document.querySelector('.main-scroll');
            const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
            const mainOverflow = mainEl ? mainEl.scrollWidth - mainEl.clientWidth : 0;
            tabOverflows.push({ title, docOverflow, mainOverflow });
            if (title === 'Token Audit') {
              const thead = document.querySelector('.data-table thead');
              const firstTd = document.querySelector('.data-table tbody td');
              tokensTheadDisplay = thead ? getComputedStyle(thead).display : '';
              tokensTdDisplay = firstTd ? getComputedStyle(firstTd).display : '';
            }
          }
          return {
            innerWidth: window.innerWidth,
            railWidth: Math.round(railRect.width),
            railOverflowX: rail ? rail.scrollWidth - rail.clientWidth : 0,
            theadDisplay: tokensTheadDisplay,
            tdDisplay: tokensTdDisplay,
            maxDocOverflow: Math.max(...tabOverflows.map((t) => t.docOverflow)),
            maxMainOverflow: Math.max(...tabOverflows.map((t) => t.mainOverflow)),
            tabOverflows,
          };
        })()`);

        const responsiveOk =
          responsive.innerWidth <= 860 &&
          responsive.railWidth > 0 &&
          responsive.railWidth <= 80 &&
          responsive.railOverflowX <= 2 &&
          responsive.maxDocOverflow <= 2 &&
          responsive.maxMainOverflow <= 2 &&
          responsive.theadDisplay === 'none' &&
          responsive.tdDisplay === 'block';

        const interactiveOk =
          interactive.visitedTabs.length === 6 &&
          interactive.themeSchemes.join(',') === 'light,dark,light dark' &&
          interactive.dialogOpenBefore &&
          interactive.stayedOpenOnError &&
          interactive.hasInlineError &&
          interactive.closedAfterCancel &&
          interactive.pageH1Count === 1 &&
          interactive.tokenScopeFilterLabels.length >= 4 &&
          interactive.chipCountsBalanced &&
          interactive.allAppScopeCountsBalanced &&
          interactive.tokenScopeFilterWorked;

        const ok = result.ready && interactiveOk && responsiveOk && errors.length === 0;
        console.log(JSON.stringify({ smokeOk: ok, result, interactive, responsive, errors }));
        app.exit(ok ? 0 : 1);
      } catch (err) {
        console.error('Smoke test failed:', err);
        app.exit(1);
      }
    });
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist-renderer', 'index.html'));
  }

  return win;
}

if (process.env.AI_ENV_SMOKE_TEST === '1') {
  app.disableHardwareAcceleration();
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
