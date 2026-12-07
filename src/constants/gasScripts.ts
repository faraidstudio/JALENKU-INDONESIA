import codeGs from '../../gas/Code.gs?raw';
import configGs from '../../gas/Config.gs?raw';
import workspaceBridgeGs from '../../gas/WorkspaceBridge.gs?raw';
import emailServiceGs from '../../gas/EmailService.gs?raw';
import emailTemplatesGs from '../../gas/EmailTemplates.gs?raw';
import billingSchedulerGs from '../../gas/BillingScheduler.gs?raw';

export interface GasScriptFileItem {
  fileName: string;
  scriptName: string;
  description: string;
  code: string;
}

export const GAS_SCRIPT_FILES: GasScriptFileItem[] = [
  {
    fileName: 'Code.gs',
    scriptName: 'Code',
    description: 'Endpoint Web App utama (doGet/doPost), routing email, scheduler, Google Sheets & Drive Bridge, serta fungsi setupDatabase().',
    code: codeGs,
  },
  {
    fileName: 'Config.gs',
    scriptName: 'Config',
    description: 'Konfigurasi Script Properties (SHARED_SECRET, APP_URL, SPREADSHEET_ID, ROOT_FOLDER_ID), zona waktu WIB, dan pengaturan email default.',
    code: configGs,
  },
  {
    fileName: 'WorkspaceBridge.gs',
    scriptName: 'WorkspaceBridge',
    description: 'Mesin Google Sheets & Drive via GAS dengan CacheService, batch read (readSheetsBatch), single-row upsertRow, dan cache subfolder Drive.',
    code: workspaceBridgeGs,
  },
  {
    fileName: 'EmailService.gs',
    scriptName: 'EmailService',
    description: 'Pengiriman email transaksional HTML dengan logo header publik via Google Drive, anti-duplikasi Email_Logs, serta antrean retry Email_Queue.',
    code: emailServiceGs,
  },
  {
    fileName: 'EmailTemplates.gs',
    scriptName: 'EmailTemplates',
    description: 'Template HTML profesional JALENKU INDONESIA untuk semua notifikasi pelanggan & admin (order, pembayaran, langganan, tagihan, voucher).',
    code: emailTemplatesGs,
  },
  {
    fileName: 'BillingScheduler.gs',
    scriptName: 'BillingScheduler',
    description: 'Trigger otomatis penjadwalan pengingat tagihan H-/H+ WIB dan pemrosesan ulang antrean email gagal.',
    code: billingSchedulerGs,
  },
];
