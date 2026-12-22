package io.github.mithraldream22.comixassembly;

import android.content.ContentResolver;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;

/**
 * AI Atelier for Android, reached through its content provider (see AI Atelier's docs/LINK.md,
 * "On Android"). Mirrors the desktop link: request({method, route, body}) answers the JSON of
 * /api/link/<route> plus its status; bytes({route}) streams thumb/<id> or file/<id>.
 * A call is rejected when AI Atelier isn't installed or can't answer (the app shows "not running").
 */
@CapacitorPlugin(name = "AtelierLink")
public class AtelierLinkPlugin extends Plugin {
    private static final String AUTHORITY = "io.github.mithraldream22.aiatelier.link";
    private static final Uri BASE = Uri.parse("content://" + AUTHORITY);

    @PluginMethod
    public void request(PluginCall call) {
        try {
            Bundle extras = new Bundle();
            extras.putString("method", call.getString("method", "GET"));
            extras.putString("route", call.getString("route", ""));
            Object body = call.getData().opt("body");
            if (body != null && body != JSONObject.NULL) extras.putString("body", body.toString());
            ContentResolver cr = getContext().getContentResolver();
            Bundle r = cr.call(BASE, "request", null, extras);
            if (r == null) { call.reject("AI Atelier didn't answer"); return; }
            int status = r.getInt("status", 0);
            if (status == 503 || status == 0) { call.reject(r.getString("error", "AI Atelier isn't available")); return; }
            JSObject out;
            String text = r.getString("body", "");
            try { out = text.isEmpty() ? new JSObject() : new JSObject(text); }
            catch (Exception e) { out = new JSObject(); out.put("error", "bad answer"); }
            out.put("status", status);
            call.resolve(out);
        } catch (Exception e) {
            // not installed, or the provider refused us
            call.reject(String.valueOf(e.getMessage()));
        }
    }

    @PluginMethod
    public void bytes(PluginCall call) {
        String route = call.getString("route", "");
        if (!route.matches("(thumb|file)/\\d+")) { call.reject("bad route"); return; }
        Uri uri = Uri.withAppendedPath(BASE, route);
        ContentResolver cr = getContext().getContentResolver();
        try (InputStream in = cr.openInputStream(uri)) {
            if (in == null) { call.reject("no data"); return; }
            ByteArrayOutputStream buf = new ByteArrayOutputStream();
            byte[] chunk = new byte[65536];
            for (int n; (n = in.read(chunk)) > 0; ) buf.write(chunk, 0, n);
            String type = cr.getType(uri);
            if (type == null) type = route.startsWith("thumb/") ? "image/jpeg" : "application/octet-stream";
            JSObject out = new JSObject();
            out.put("type", type);
            out.put("base64", Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP));
            call.resolve(out);
        } catch (Exception e) {
            call.reject(String.valueOf(e.getMessage()));
        }
    }
}
