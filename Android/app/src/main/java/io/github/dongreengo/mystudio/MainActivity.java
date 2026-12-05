package io.github.dongreengo.mystudio;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * My Studio pour Android : une fenêtre (WebView) sur l'appli publiée sur GitHub Pages.
 * Après le premier lancement, l'appli marche hors ligne (son « service worker » garde une copie)
 * et se met à jour toute seule quand une nouvelle version est publiée.
 * Ce fichier ajoute ce qu'une WebView ne sait pas faire seule : appareil photo, enregistrement
 * des photos dans la galerie, partage vers Leboncoin / Vinted, réception de photos partagées.
 */
public class MainActivity extends Activity {

    static final String HOTE = "dongreengo.github.io";
    static final String CHEMIN = "/my-studio/";
    static final String ADRESSE = "https://" + HOTE + CHEMIN;
    private static final int REQ_CHOISIR = 1, REQ_PHOTO = 2, REQ_ENREGISTRER = 3;
    private static final int MAX_RECUES = 30;

    private WebView web;
    private FrameLayout racine;
    private ValueCallback<Uri[]> choixFichier;
    private Uri photoPrise;
    private byte[] aEnregistrer;
    private boolean pagePrete;
    private boolean sombre;
    /** Photos reçues par « Partager › My Studio », en attente que la page les prenne. */
    private final List<JSONObject> recues = new ArrayList<>();

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Affichage bord à bord, avec des marges pour la barre d'état, la barre du bas et le clavier
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        racine = new FrameLayout(this);
        web = new WebView(this);
        racine.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(racine);
        ViewCompat.setOnApplyWindowInsetsListener(racine, (v, ins) -> {
            Insets b = ins.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        sombre = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        appliquerApparence();

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        web.addJavascriptInterface(new Pont(), "MyStudioAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOTE.equals(u.getHost()) && u.getPath() != null && u.getPath().startsWith(CHEMIN)) return false;
                ouvrirAilleurs(u);       // liens externes (obtenir une clé API…) : dans le navigateur
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pagePrete = url != null && url.startsWith(ADRESSE);
                if (pagePrete && !recues.isEmpty()) signalerRecues();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest req, WebResourceError err) {
                // Tout premier lancement sans internet : petite page d'explication avec « Réessayer »
                if (req.isForMainFrame()) {
                    pagePrete = false;
                    view.loadDataWithBaseURL(null, pageHorsLigne(), "text/html", "utf-8", null);
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (choixFichier != null) choixFichier.onReceiveValue(null);
                choixFichier = cb;
                boolean images = false;
                String[] acc = p.getAcceptTypes();
                if (acc != null) for (String a : acc) if (a != null && a.startsWith("image/")) images = true;
                try {
                    if (images && p.isCaptureEnabled()) {
                        prendrePhoto();
                    } else {
                        Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE)
                                .setType(images ? "image/*" : "*/*")
                                .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                        startActivityForResult(Intent.createChooser(i, "Choisir"), REQ_CHOISIR);
                    }
                } catch (Exception e) {
                    choixFichier = null;
                    return false;
                }
                return true;
            }
        });

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::retour);
        }

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        recevoir(getIntent());
        if (web.getUrl() == null) web.loadUrl(ADRESSE);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        recevoir(intent);
        if (pagePrete && !recues.isEmpty()) signalerRecues();
    }

    /** Photos partagées depuis la galerie vers My Studio. */
    private void recevoir(Intent intent) {
        if (intent == null) return;
        List<Uri> uris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) uris.add(u);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> l = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (l != null) uris.addAll(l);
        }
        intent.setAction(Intent.ACTION_MAIN);      // ne pas recevoir deux fois (rotation…)
        for (Uri u : uris) {
            if (recues.size() >= MAX_RECUES) break;
            try {
                byte[] octets = lireTout(u);
                if (octets == null) continue;
                JSONObject o = new JSONObject();
                String type = getContentResolver().getType(u);
                o.put("nom", nomDe(u));
                o.put("type", type == null ? "image/jpeg" : type);
                o.put("donnees", Base64.encodeToString(octets, Base64.NO_WRAP));
                recues.add(o);
            } catch (Exception ignored) {
            }
        }
        if (!uris.isEmpty() && recues.isEmpty()) Toast.makeText(this, "Ces photos n'ont pas pu être lues.", Toast.LENGTH_LONG).show();
    }

    private void signalerRecues() {
        web.evaluateJavascript("window.myStudioRecevoir&&window.myStudioRecevoir()", null);
    }

    private byte[] lireTout(Uri u) {
        try (InputStream in = getContentResolver().openInputStream(u)) {
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n, total = 0;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > 40 * 1024 * 1024) return null;
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } catch (Exception e) {
            return null;
        }
    }

    private String nomDe(Uri u) {
        try (Cursor c = getContentResolver().query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
        }
        return "photo.jpg";
    }

    /** Appareil photo : la photo est écrite dans un fichier de l'appli, puis donnée à la page. */
    private void prendrePhoto() throws Exception {
        File dossier = new File(getCacheDir(), "photos");
        if (!dossier.exists() && !dossier.mkdirs()) throw new Exception("dossier");
        File f = new File(dossier, "photo-" + System.currentTimeMillis() + ".jpg");
        photoPrise = FileProvider.getUriForFile(this, getPackageName() + ".fichiers", f);
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                .putExtra(MediaStore.EXTRA_OUTPUT, photoPrise)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(ClipData.newRawUri("", photoPrise));
        startActivityForResult(i, REQ_PHOTO);
    }

    private void ouvrirAilleurs(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Aucune appli ne peut ouvrir ce lien.", Toast.LENGTH_SHORT).show();
        }
    }

    private String pageHorsLigne() {
        String fond = sombre ? "#141213" : "#F5F3F3", texte = sombre ? "#F2EEEE" : "#1C1A1B";
        return "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>"
                + "<body style='font-family:sans-serif;background:" + fond + ";color:" + texte + ";display:grid;place-items:center;min-height:90vh;text-align:center;padding:24px'>"
                + "<div><h2>Connexion nécessaire</h2><p>Au tout premier lancement, My Studio a besoin d'internet pour s'installer.<br>Ensuite, il marche aussi hors ligne.</p>"
                + "<p><button style='font-size:1.1em;padding:12px 22px;border-radius:12px;border:0;background:#D9481C;color:#fff' onclick=\"location.href='" + ADRESSE + "'\">Réessayer</button></p></div>";
    }

    private void retour() {
        if (web != null && web.canGoBack()) web.goBack();      // ferme la feuille ouverte (elle a ajouté une étape d'historique)
        else finish();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        retour();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_CHOISIR) {
            if (choixFichier == null) return;
            Uri[] res = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    ClipData c = data.getClipData();
                    res = new Uri[c.getItemCount()];
                    for (int i = 0; i < c.getItemCount(); i++) res[i] = c.getItemAt(i).getUri();
                } else if (data.getData() != null) {
                    res = new Uri[]{data.getData()};
                }
            }
            choixFichier.onReceiveValue(res);
            choixFichier = null;
        } else if (requestCode == REQ_PHOTO) {
            if (choixFichier == null) return;
            choixFichier.onReceiveValue(resultCode == RESULT_OK && photoPrise != null ? new Uri[]{photoPrise} : null);
            choixFichier = null;
        } else if (requestCode == REQ_ENREGISTRER) {
            boolean ok = false;
            if (resultCode == RESULT_OK && data != null && data.getData() != null && aEnregistrer != null) {
                try (OutputStream out = getContentResolver().openOutputStream(data.getData(), "wt")) {
                    if (out != null) {
                        out.write(aEnregistrer);
                        ok = true;
                    }
                } catch (Exception ignored) {
                }
            }
            aEnregistrer = null;
            Toast.makeText(this, ok ? "Fichier enregistré" : "Fichier non enregistré", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    private void appliquerApparence() {
        racine.setBackgroundColor(sombre ? 0xFF141213 : 0xFFF5F3F3);
        WindowInsetsControllerCompat barres = WindowCompat.getInsetsController(getWindow(), racine);
        barres.setAppearanceLightStatusBars(!sombre);
        barres.setAppearanceLightNavigationBars(!sombre);
    }

    /** Enregistre un fichier : photos dans Images/My Studio, le reste dans Téléchargements/My Studio. */
    private boolean enregistrer(String nom, String type, byte[] octets) throws Exception {
        ContentResolver cr = getContentResolver();
        boolean image = type != null && type.startsWith("image/");
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, nom);
            v.put(MediaStore.MediaColumns.MIME_TYPE, type);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, (image ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS) + "/My Studio");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri dest = cr.insert(image ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            if (dest == null) return false;
            try (OutputStream out = cr.openOutputStream(dest)) {
                if (out == null) return false;
                out.write(octets);
            }
            v.clear();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            cr.update(dest, v, null, null);
            return true;
        }
        // Android 8 et 9 : l'utilisateur choisit où enregistrer
        aEnregistrer = octets;
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(type).putExtra(Intent.EXTRA_TITLE, nom);
        startActivityForResult(i, REQ_ENREGISTRER);
        return true;
    }

    /** Fonctions appelées par la page (window.MyStudioAndroid). */
    private class Pont {
        private final Handler ui = new Handler(Looper.getMainLooper());

        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "";
            }
        }

        /** Le thème de la page : couleurs des barres du téléphone. */
        @JavascriptInterface
        public void setDark(boolean nuit) {
            ui.post(() -> {
                sombre = nuit;
                appliquerApparence();
            });
        }

        /** Enregistre un fichier (données en base64). Renvoie false en cas d'échec. */
        @JavascriptInterface
        public boolean saveFile(String nom, String type, String base64) {
            try {
                byte[] octets = Base64.decode(base64, Base64.DEFAULT);
                final boolean[] ok = {false};
                if (Build.VERSION.SDK_INT >= 29) return enregistrer(nom, type, octets);
                ui.post(() -> {
                    try {
                        ok[0] = enregistrer(nom, type, octets);
                    } catch (Exception ignored) {
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /** Partage des photos (+ texte) vers Leboncoin, Vinted, WhatsApp… fichiers = [{nom, type, donnees}] */
        @JavascriptInterface
        public boolean shareFiles(String fichiersJson, String texte, String titre) {
            try {
                File dossier = new File(getCacheDir(), "partage");
                if (dossier.exists()) {
                    File[] anciens = dossier.listFiles();
                    if (anciens != null) for (File f : anciens) //noinspection ResultOfMethodCallIgnored
                        f.delete();
                } else if (!dossier.mkdirs()) return false;
                JSONArray l = new JSONArray(fichiersJson);
                ArrayList<Uri> uris = new ArrayList<>();
                String type = null;
                for (int i = 0; i < l.length(); i++) {
                    JSONObject o = l.getJSONObject(i);
                    File f = new File(dossier, o.getString("nom").replaceAll("[^A-Za-z0-9._-]", "_"));
                    try (FileOutputStream out = new FileOutputStream(f)) {
                        out.write(Base64.decode(o.getString("donnees"), Base64.DEFAULT));
                    }
                    uris.add(FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fichiers", f));
                    String t = o.optString("type", "image/jpeg");
                    type = type == null || type.equals(t) ? t : "image/*";
                }
                Intent i;
                if (uris.size() == 1) {
                    i = new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_STREAM, uris.get(0));
                } else {
                    i = new Intent(Intent.ACTION_SEND_MULTIPLE).putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
                }
                i.setType(type == null ? "text/plain" : type);
                if (texte != null && !texte.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, texte);
                if (titre != null && !titre.isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, titre);
                if (!uris.isEmpty()) {
                    ClipData clip = ClipData.newRawUri("", uris.get(0));
                    for (int k = 1; k < uris.size(); k++) clip.addItem(new ClipData.Item(uris.get(k)));
                    i.setClipData(clip);
                }
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                final Intent envoi = Intent.createChooser(i, "Partager");
                ui.post(() -> {
                    try {
                        startActivity(envoi);
                    } catch (Exception e) {
                        Toast.makeText(MainActivity.this, "Le partage n'a pas marché.", Toast.LENGTH_LONG).show();
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void copyText(String texte) {
            ui.post(() -> {
                ClipboardManager cm = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) cm.setPrimaryClip(ClipData.newPlainText("My Studio", texte));
            });
        }

        /** Photos reçues par « Partager › My Studio » : la page les prend une par une. */
        @JavascriptInterface
        public int receivedCount() {
            synchronized (recues) {
                return recues.size();
            }
        }

        @JavascriptInterface
        public String takeReceived() {
            synchronized (recues) {
                return recues.isEmpty() ? "" : recues.remove(0).toString();
            }
        }
    }
}
