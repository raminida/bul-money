package kr.bulyang.money.alerts;
import android.app.*;
import android.content.*;
import android.os.Bundle;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import java.util.*;
public final class Main extends Activity {
    private SharedPreferences p;
    private LinearLayout pane;
    int dp(int n){return (int)(n*getResources().getDisplayMetrics().density);}
    TextView label(String s,int size){
        TextView v=new TextView(this);v.setText(s);v.setTextSize(size);v.setTextColor(0xff103e34);
        v.setPadding(0,dp(9),0,dp(9));pane.addView(v);return v;
    }
    void action(String s,View.OnClickListener l){
        Button b=new Button(this);b.setText(s);b.setTextColor(0xff10593d);b.setOnClickListener(l);
        pane.addView(b,new LinearLayout.LayoutParams(-1,-2));
    }
    private boolean allowed(){return getSystemService(NotificationManager.class).isNotificationListenerAccessGranted(new ComponentName(this,Alerts.class));}
    @Override public void onCreate(Bundle b){
        super.onCreate(b);
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE,WindowManager.LayoutParams.FLAG_SECURE);
        p=getSharedPreferences("ledger",MODE_PRIVATE);
    }
    @Override protected void onResume(){super.onResume();draw();}
    void draw(){
        ScrollView sc=new ScrollView(this);sc.setBackgroundColor(0xfff4f6f3);
        pane=new LinearLayout(this);pane.setOrientation(LinearLayout.VERTICAL);
        pane.setPadding(dp(22),dp(42),dp(22),dp(46));sc.addView(pane);setContentView(sc);
        label("불양TV  ·  알림함",26).setTypeface(null,1);
        boolean on=p.getBoolean("on",false);
        label(on&&allowed()?"선택한 앱의 새 알림만 처리 중":"기록 일시정지",18);
        label("이 도우미에는 인터넷 권한이 없습니다. 안드로이드 알림 접근 권한은 다른 앱의 알림도 볼 수 있는 넓은 권한입니다. 선택한 금융 앱의 원화 거래 후보만 이 기기에 기록합니다. 원문·계좌번호·가맹점·인증 정보는 저장하지 않습니다.",14);
        label("초안에는 앱, 시각, 구분, 금액만 남습니다. 최대 200건이며 7일 지난 초안은 다음 확인 때 정리합니다. 알림 숨김, 묶음·중복 및 양식 변경으로 누락이나 오분류가 생길 수 있습니다.",14);
        for(int i=0;i<Parser.NAMES.length;i++){
            final int j=i;
            CheckBox c=new CheckBox(this);c.setText(Parser.NAMES[j]);c.setTextSize(16);
            c.setChecked(p.getBoolean("b"+j,false));c.setOnCheckedChangeListener((v,checked)->p.edit().putBoolean("b"+j,checked).apply());pane.addView(c);
        }
        action(allowed()?"알림 권한 관리 · 해제":"안드로이드 알림 접근 설정 열기",v->startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
        action(on?"기록 중지":"내가 선택한 앱만 기록 시작",v->{
            if(!on&&!allowed()){Toast.makeText(this,"설정에서 불양TV 알림함에 알림 접근을 허용하세요.",Toast.LENGTH_LONG).show();return;}
            boolean any=false;for(int i=0;i<Parser.NAMES.length;i++)any|=p.getBoolean("b"+i,false);
            if(!on&&!any){Toast.makeText(this,"먼저 대상 앱을 선택하세요.",Toast.LENGTH_SHORT).show();return;}
            p.edit().putBoolean("on",!on).apply();draw();
        });
        action("목록 새로고침",v->draw());
        Set<String> keep=Alerts.recent(p);p.edit().putStringSet("drafts",keep).apply();
        label("거래 후보  "+keep.size()+"건",21).setTypeface(null,1);
        label("거래를 눌러 확인한 뒤 불양TV 머니로 한 건씩 옮기세요. 본 앱에서 저장한 뒤 이곳에서 초안을 지울 수 있어요.",14);
        ArrayList<String> rows=new ArrayList<>(keep);Collections.sort(rows,Collections.reverseOrder());
        for(String row:rows){
            String[] x=row.split(":");long time=Long.parseLong(x[0]),value=Long.parseLong(x[3]);int bank=Integer.parseInt(x[1]),kind=Integer.parseInt(x[2]);
            String msg=String.format(Locale.KOREA,"%1$tm/%1$td %1$tH:%1$tM   %2$s · %3$s    %4$,d원",new Date(time),Parser.NAMES[bank],Parser.TYPES[kind],value);
            action(msg,v->new AlertDialog.Builder(this).setTitle("거래 후보 확인").setMessage(msg+"\n\n날짜·금액·구분·앱만 본 앱 입력창으로 넘깁니다. 장부에 자동으로 저장되지 않습니다.")
            .setPositiveButton("머니에서 검토",(d,i)->{
                Intent it=new Intent("kr.bulyang.REVIEW").setClassName("kr.bulyang.money","kr.bulyang.money.Main");
                it.putExtra("bank",bank).putExtra("kind",kind).putExtra("amount",value).putExtra("time",time);
                try{if(getPackageManager().checkSignatures(getPackageName(),"kr.bulyang.money")!=android.content.pm.PackageManager.SIGNATURE_MATCH)throw new ActivityNotFoundException();
                startActivity(it);}catch(ActivityNotFoundException missing){Toast.makeText(this,"같은 배포본의 불양TV 머니를 먼저 설치해 주세요.",Toast.LENGTH_LONG).show();}
            }).setNeutralButton("초안 삭제",(d,i)->{Set<String> current=Alerts.recent(p);current.remove(row);p.edit().putStringSet("drafts",current).apply();draw();}).setNegativeButton("뒤로",null).show());
        }
    }
}
