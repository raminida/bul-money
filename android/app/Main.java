package kr.bulyang.money;
import android.app.*;
import android.os.*;
import android.content.Intent;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.util.*;

public final class Main extends Activity {
    private WebView view;
    private boolean ready;
    private static final String ROOT="https://appassets.androidplatform.net/";
    private static final String[] BANKS={"신한은행","신한카드","토스뱅크","현대카드","카카오페이"};
    private static final String[] KINDS={"지출","수입","환불","이체","카드대금"};
    private static final Map<String,String> MIME=new HashMap<>();
    static { MIME.put("index.html","text/html");MIME.put("app.js","application/javascript");MIME.put("style.css","text/css");MIME.put("mark.svg","image/svg+xml"); }
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,WindowManager.LayoutParams.FLAG_SECURE);
        view=new WebView(this);
        view.setOnApplyWindowInsetsListener((v,w)->{
            v.setPadding(w.getSystemWindowInsetLeft(),w.getSystemWindowInsetTop(),w.getSystemWindowInsetRight(),w.getSystemWindowInsetBottom());return w.consumeSystemWindowInsets();
        });
        view.setBackgroundColor(0xfff4f6f3);
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        setContentView(view);
        WebSettings s=view.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        view.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onJsConfirm(WebView w,String url,String msg,JsResult res){
                new AlertDialog.Builder(Main.this).setMessage(msg).setPositiveButton("기록",(d,i)->res.confirm()).setNegativeButton("취소",(d,i)->res.cancel()).setOnCancelListener(d->res.cancel()).show();return true;
            }
        });
        view.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return true;}
            public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r){
                String u=r.getUrl().toString();
                if(u.startsWith(ROOT)){
                    String path=u.substring(ROOT.length());
                    if(MIME.containsKey(path))try{return new WebResourceResponse(MIME.get(path),"UTF-8",getAssets().open(path));}catch(IOException ignored){}
                }
                if(u.startsWith("https://identitytoolkit.googleapis.com/")||u.startsWith("https://firestore.googleapis.com/")||u.startsWith("https://securetoken.googleapis.com/"))return null;
                return new WebResourceResponse("text/plain","UTF-8",new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView w,String url){if((ROOT+"index.html").equals(url)){ready=true;review();}}
        });
        view.loadUrl(ROOT+"index.html");
    }
    @Override protected void onNewIntent(Intent i){super.onNewIntent(i);setIntent(i);if(ready)review();}
    private void review(){
        Intent intent=getIntent();
        if(!"kr.bulyang.REVIEW".equals(intent.getAction()))return;
        setIntent(new Intent());
        int s=intent.getIntExtra("bank",-1),k=intent.getIntExtra("kind",-1);
        long amount=intent.getLongExtra("amount",0),time=intent.getLongExtra("time",0);
        if(s<0||s>=BANKS.length||k<0||k>=KINDS.length||amount<1||amount>999999999999L||time<=0||time>System.currentTimeMillis()+60000)return;
        java.text.SimpleDateFormat df=new java.text.SimpleDateFormat("yyyy-MM-dd",Locale.US);
        df.setTimeZone(TimeZone.getTimeZone("Asia/Seoul"));
        String call="window.onReviewedAlert('"+BANKS[s]+"','"+KINDS[k]+"',"+amount+",'"+df.format(new Date(time))+"')";
        view.evaluateJavascript(call, v->{if(!"true".equals(v))android.widget.Toast.makeText(this,"열려 있는 입력창을 닫고 알림함에서 다시 선택하세요.",android.widget.Toast.LENGTH_LONG).show();});
    }
    @Override protected void onDestroy(){view.destroy();super.onDestroy();}
}
