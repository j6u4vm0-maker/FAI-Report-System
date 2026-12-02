using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;

internal static class OfflineUpdateLauncher
{
    private const string Title = "FAI 離線更新";

    [STAThread]
    private static int Main()
    {
        Console.Title = Title;
        Console.OutputEncoding = Encoding.UTF8;

        try
        {
            using (var picker = new FolderBrowserDialog())
            {
                picker.Description = "請選擇內網電腦上原本的 FAI 系統資料夾";
                picker.ShowNewFolderButton = false;
                if (picker.ShowDialog() != DialogResult.OK) return 0;

                string target = Path.GetFullPath(picker.SelectedPath).TrimEnd(Path.DirectorySeparatorChar);
                if (!File.Exists(Path.Combine(target, "package.json")) ||
                    !File.Exists(Path.Combine(target, ".env")) ||
                    !File.Exists(Path.Combine(target, "prisma", "dev.db")) ||
                    !Directory.Exists(Path.Combine(target, "drawings")))
                    throw new InvalidOperationException("所選資料夾缺少 FAI 資料庫、圖面或系統設定。");

                var answer = MessageBox.Show(
                    "即將更新以下 FAI 系統。請確認同仁已儲存資料並關閉填報頁。\r\n\r\n" + target,
                    Title, MessageBoxButtons.OKCancel, MessageBoxIcon.Information, MessageBoxDefaultButton.Button2);
                if (answer != DialogResult.OK) return 0;

                ApplyUpdate(target);
            }

            MessageBox.Show("更新完成。備份與更新紀錄位於 FAI 的 backups 資料夾。", Title,
                MessageBoxButtons.OK, MessageBoxIcon.Information);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine(error.Message);
            MessageBox.Show(error.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }

    private static void ApplyUpdate(string target)
    {
        string lockPath = Path.Combine(target, ".fai-exe-update.lock");
        using (var updateLock = new FileStream(lockPath, FileMode.CreateNew, FileAccess.Write,
            FileShare.None, 1, FileOptions.DeleteOnClose))
        using (Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("FAI.Payload.zip"))
        using (var sha = SHA256.Create())
        {
            if (payload == null) throw new InvalidOperationException("執行檔缺少更新內容。");

            Console.WriteLine("正在驗證更新內容…");
            string hash = BitConverter.ToString(sha.ComputeHash(payload)).Replace("-", "");
            if (!String.Equals(hash, PayloadHash.Value, StringComparison.Ordinal))
                throw new InvalidOperationException("更新內容校驗失敗，請重新複製執行檔。");

            string stage = Path.Combine(target, ".fai-exe-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            try
            {
                Console.WriteLine("正在解壓縮離線更新套件…");
                payload.Position = 0;
                using (var zip = new ZipArchive(payload, ZipArchiveMode.Read, true))
                    zip.ExtractToDirectory(stage);

                string script = Path.Combine(stage, "scripts", "apply_offline_package.ps1");
                var start = new ProcessStartInfo
                {
                    FileName = Path.Combine(Environment.SystemDirectory, "WindowsPowerShell", "v1.0", "powershell.exe"),
                    Arguments = "-NoLogo -NoProfile -ExecutionPolicy Bypass -File \"" + script +
                        "\" -ExtractDir \"" + stage + "\" -TargetDir \"" + target + "\"",
                    WorkingDirectory = target,
                    UseShellExecute = false
                };
                using (Process updater = Process.Start(start))
                {
                    updater.WaitForExit();
                    if (updater.ExitCode != 0)
                        throw new InvalidOperationException("更新未完成。請查看主控台訊息及 FAI 的備份或建置紀錄。");
                }
            }
            finally
            {
                try { Directory.Delete(stage, true); }
                catch (IOException error) { Console.Error.WriteLine(error.Message); }
                catch (UnauthorizedAccessException error) { Console.Error.WriteLine(error.Message); }
            }
        }
    }
}
