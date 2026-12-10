'use strict';

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, Menu, shell, ipcMain, dialog } = require('electron');

function registerPrintIpcHandler() {
  ipcMain.removeHandler('desktop:print-html');
  ipcMain.handle('desktop:print-html', async (event, payload) => {
    const html = String(payload?.html || '');
    const isPdf = Boolean(payload?.pdf);
    const suggestedFileName = String(payload?.suggestedFileName || 'laser-crm-document.pdf').replace(/[\\/:*?"<>|]+/g, '_');

    if (!html.trim()) {
      return { ok: false, error: 'لا يوجد محتوى للطباعة' };
    }

    const parentWin = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getFocusedWindow() || undefined;
    let printWin = null;

    try {
      let targetPdfPath = '';
      if (isPdf) {
        const defaultName = suggestedFileName.toLowerCase().endsWith('.pdf')
          ? suggestedFileName
          : `${suggestedFileName}.pdf`;
        const saveRes = await dialog.showSaveDialog(parentWin, {
          title: 'حفظ المستند بصيغة PDF',
          defaultPath: path.join(app.getPath('documents'), defaultName),
          filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
        });
        if (saveRes.canceled || !saveRes.filePath) {
          return { ok: false, canceled: true };
        }
        targetPdfPath = saveRes.filePath;
      }

      printWin = new BrowserWindow({
        show: false,
        width: 960,
        height: 1200,
        backgroundColor: '#ffffff',
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });

      const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
      await printWin.loadURL(dataUrl);
      // Small settle delay for images/fonts to finish painting
      await new Promise((resolve) => setTimeout(resolve, 180));

      if (isPdf) {
        const pdfBuffer = await printWin.webContents.printToPDF({
          printBackground: true,
          pageSize: 'A4',
          landscape: Boolean(payload?.landscape),
          margins: { marginType: 'default' },
        });
        fs.writeFileSync(targetPdfPath, pdfBuffer);
        return { ok: true, filePath: targetPdfPath };
      }

      const printResult = await new Promise((resolve) => {
        printWin.webContents.print(
          {
            silent: false,
            printBackground: true,
          },
          (success, failureReason) => {
            if (success) {
              resolve({ ok: true });
            } else if (failureReason === 'cancelled' || failureReason === 'canceled') {
              resolve({ ok: false, canceled: true });
            } else {
              resolve({ ok: false, error: failureReason || 'تعذر إرسال المستند إلى الطابعة' });
            }
          }
        );
      });
      return printResult;
    } catch (err) {
      return { ok: false, error: err ? String(err.message || err) : 'حدث خطأ أثناء الطباعة أو التصدير' };
    } finally {
      if (printWin && !printWin.isDestroyed()) {
        printWin.close();
      }
    }
  });
}

function startDesktopApp(options) {
  const mode = options.mode === 'employee' ? 'employee' : 'admin';
  const isAdmin = mode === 'admin';

  const appTitle = isAdmin
    ? 'LASER CRM Admin — نظام إدارة ورشة ومطبعة الليزر'
    : 'LASER CRM Employee — تطبيق الموظف';

  const htmlFile = isAdmin ? 'admin.html' : 'employee.html';

  // Ensure each app has its own isolated userData directory if both are run on the same PC
  app.setName(isAdmin ? 'LASER CRM Admin' : 'LASER CRM Employee');

  const gotSingleInstanceLock = app.requestSingleInstanceLock();
  if (!gotSingleInstanceLock) {
    app.quit();
    return;
  }

  let mainWindow = null;
  let adminServer = null;
  let serverStartupError = null;

  async function ensureAdminServer() {
    if (!isAdmin) return;
    try {
      const { startAdminServer } = require('./server.cjs');
      adminServer = await startAdminServer({
        userDataDir: app.getPath('userData'),
        port: Number(process.env.LASER_CRM_PORT || 3000),
      });
    } catch (err) {
      serverStartupError = err ? String(err.message || err) : 'Unknown server error';
      console.error('[LASER CRM Admin] Failed to start embedded server:', err);
    }
  }

  function createMainWindow() {
    const serverPort = adminServer ? adminServer.port : Number(process.env.LASER_CRM_PORT || 3000);
    mainWindow = new BrowserWindow({
      width: isAdmin ? 1366 : 1200,
      height: isAdmin ? 860 : 820,
      minWidth: isAdmin ? 1024 : 960,
      minHeight: 640,
      title: appTitle,
      backgroundColor: '#f4f6fb',
      autoHideMenuBar: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        additionalArguments: [`--laser-mode=${mode}`, `--laser-server-port=${serverPort}`],
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    });

    Menu.setApplicationMenu(null);

    const entryPath = path.join(__dirname, '..', htmlFile);
    mainWindow.loadFile(entryPath, { query: { app: mode } });

    mainWindow.once('ready-to-show', () => {
      if (!mainWindow) return;
      mainWindow.show();
      if (isAdmin) {
        mainWindow.maximize();
      }
    });

    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
      if (url.startsWith('http://') || url.startsWith('https://')) {
        shell.openExternal(url);
      }
      return { action: 'deny' };
    });

    mainWindow.on('closed', () => {
      mainWindow = null;
    });
  }

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    registerPrintIpcHandler();

    if (isAdmin) {
      await ensureAdminServer();
      ipcMain.handle('desktop:get-server-info', () => {
        if (adminServer) {
          return adminServer.getInfo();
        }
        return {
          running: false,
          port: Number(process.env.LASER_CRM_PORT || 3000),
          localUrl: '',
          lanAddresses: [],
          lanUrls: [],
          dbFilePath: path.join(app.getPath('userData'), 'database.json'),
          connectedEmployees: [],
          error: serverStartupError || 'تعذر تشغيل الخادم المحلي',
        };
      });
    } else {
      ipcMain.handle('desktop:get-server-info', () => null);
    }

    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createMainWindow();
      }
    });
  });

  app.on('before-quit', () => {
    if (adminServer) {
      void adminServer.close();
      adminServer = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}

module.exports = { startDesktopApp };
