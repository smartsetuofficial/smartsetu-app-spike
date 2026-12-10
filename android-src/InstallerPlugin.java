package PKGPLACEHOLDER;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/* SmartSetu in-app update (D-215). Downloads the ONE fixed APK address below (never an address given by data), hands it to the Android installer
 * and reports one short state to the app: confirm, done, cancelled or failed. Android itself checks that the new APK has the same signing key. */
@CapacitorPlugin(name = "SmartSetuInstaller")
public class InstallerPlugin extends Plugin {
    private static final String ACTION = "in.smartsetu.app.INSTALL_STATUS";
    private static final String APK_URL = "https://github.com/smartsetuofficial/smartsetu-releases/releases/latest/download/SmartSetu.apk";
    private static final long MAX_BYTES = 80L * 1024L * 1024L;
    private static final long MIN_BYTES = 1024L * 1024L;
    private BroadcastReceiver receiver;
    private volatile boolean busy = false;

    @Override
    public void load() {
        try {
            receiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context c, Intent i) {
                    handleStatus(i);
                }
            };
            IntentFilter f = new IntentFilter(ACTION);
            if (Build.VERSION.SDK_INT >= 33) {
                getContext().registerReceiver(receiver, f, Context.RECEIVER_NOT_EXPORTED);
            } else {
                getContext().registerReceiver(receiver, f);
            }
        } catch (Throwable t) {
            receiver = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        try {
            if (receiver != null) getContext().unregisterReceiver(receiver);
        } catch (Throwable t) {
            // nothing to do
        }
        receiver = null;
    }

    private void event(String state) {
        JSObject o = new JSObject();
        o.put("state", state);
        notifyListeners("installState", o);
    }

    @SuppressWarnings("deprecation")
    private void handleStatus(Intent i) {
        int st = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (st == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm == null) {
                busy = false;
                event("failed");
                return;
            }
            confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getContext().startActivity(confirm);
                event("confirm");
            } catch (Throwable t) {
                busy = false;
                event("failed");
            }
            return;
        }
        busy = false;
        deleteApk();
        if (st == PackageInstaller.STATUS_SUCCESS) event("done");
        else if (st == PackageInstaller.STATUS_FAILURE_ABORTED) event("cancelled");
        else event("failed");
    }

    private File apkFile() {
        return new File(getContext().getCacheDir(), "SmartSetu-update.apk");
    }

    private void deleteApk() {
        try {
            File f = apkFile();
            if (f.exists()) f.delete();
        } catch (Throwable t) {
            // nothing to do
        }
    }

    @PluginMethod
    public void canInstall(PluginCall call) {
        boolean ok = Build.VERSION.SDK_INT < 26 || getContext().getPackageManager().canRequestPackageInstalls();
        JSObject r = new JSObject();
        r.put("allowed", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            }
            call.resolve();
        } catch (Throwable t) {
            call.reject("settings");
        }
    }

    @PluginMethod
    public void install(final PluginCall call) {
        if (busy) {
            call.reject("busy");
            return;
        }
        busy = true;
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    File f = download();
                    commit(f);
                    call.resolve();
                } catch (Throwable t) {
                    busy = false;
                    deleteApk();
                    call.reject("failed");
                }
            }
        }).start();
    }

    private static boolean okHost(String h) {
        return h != null && (h.equals("github.com") || h.endsWith(".githubusercontent.com"));
    }

    private File download() throws IOException {
        String u = APK_URL;
        HttpURLConnection c = null;
        for (int n = 0; n < 6; n++) {
            URL url = new URL(u);
            if (!"https".equals(url.getProtocol()) || !okHost(url.getHost())) throw new IOException("address");
            c = (HttpURLConnection) url.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                c = null;
                if (loc == null) throw new IOException("redirect");
                u = new URL(url, loc).toString();
                continue;
            }
            if (code != 200) {
                c.disconnect();
                throw new IOException("status");
            }
            break;
        }
        if (c == null) throw new IOException("redirects");
        File f = apkFile();
        long total = 0;
        byte[] head = new byte[2];
        InputStream in = null;
        OutputStream out = null;
        try {
            in = c.getInputStream();
            out = new FileOutputStream(f);
            byte[] buf = new byte[16384];
            int r;
            while ((r = in.read(buf)) > 0) {
                if (total < 2) {
                    for (int k = 0; k < r && total + k < 2; k++) head[(int) total + k] = buf[k];
                }
                total += r;
                if (total > MAX_BYTES) throw new IOException("size");
                out.write(buf, 0, r);
            }
        } finally {
            try { if (out != null) out.close(); } catch (IOException e) { /* nothing to do */ }
            try { if (in != null) in.close(); } catch (IOException e) { /* nothing to do */ }
            c.disconnect();
        }
        if (total < MIN_BYTES || head[0] != 'P' || head[1] != 'K') throw new IOException("file");
        return f;
    }

    private void commit(File f) throws IOException {
        Context ctx = getContext();
        PackageInstaller pi = ctx.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(ctx.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = pi.createSession(p);
        PackageInstaller.Session s = pi.openSession(id);
        try {
            InputStream in = new FileInputStream(f);
            OutputStream out = s.openWrite("SmartSetu.apk", 0, f.length());
            try {
                byte[] buf = new byte[65536];
                int r;
                while ((r = in.read(buf)) > 0) out.write(buf, 0, r);
                s.fsync(out);
            } finally {
                try { out.close(); } catch (IOException e) { /* nothing to do */ }
                try { in.close(); } catch (IOException e) { /* nothing to do */ }
            }
            Intent it = new Intent(ACTION).setPackage(ctx.getPackageName());
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent pend = PendingIntent.getBroadcast(ctx, id, it, flags);
            s.commit(pend.getIntentSender());
        } catch (IOException e) {
            s.abandon();
            throw e;
        } catch (RuntimeException e) {
            s.abandon();
            throw e;
        } finally {
            s.close();
        }
    }
}
