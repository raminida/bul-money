package kr.bulyang.money.alerts;
import android.app.Notification;
import android.service.notification.*;
import android.content.*;
import android.os.Bundle;
import java.util.*;
public final class Alerts extends NotificationListenerService {
    static Set<String> recent(SharedPreferences p){
        Set<String> keep=new HashSet<>();
        for(String row:p.getStringSet("drafts",Collections.emptySet())){
            if(row.matches("[0-9]{13}:[0-4]:[0-4]:[0-9]{1,12}")&&Long.parseLong(row.substring(0,13))>System.currentTimeMillis()-7L*86400000)keep.add(row);
        }
        return keep;
    }
    @Override public void onNotificationPosted(StatusBarNotification n){
        int bank=Parser.index(n.getPackageName());
        if(bank<0||n.isOngoing())return;
        SharedPreferences p=getSharedPreferences("ledger",MODE_PRIVATE);
        if(!p.getBoolean("on",false)||!p.getBoolean("b"+bank,false))return;
        Notification x=n.getNotification();
        if((x.flags&Notification.FLAG_GROUP_SUMMARY)!=0||x.extras==null)return;
        Bundle e=x.extras;
        String body=e.getCharSequence(Notification.EXTRA_TITLE,"")+" "+e.getCharSequence(Notification.EXTRA_TEXT,"");
        long[] r=Parser.read(body);
        if(r==null)return;
        Set<String> rows=recent(p);
        String suffix=":"+bank+":"+r[0]+":"+r[1];
        for(String a:rows)if(a.endsWith(suffix)&&Math.abs(n.getPostTime()-Long.parseLong(a.substring(0,13)))<5000)return;
        rows.add(n.getPostTime()+suffix);
        if(rows.size()>200)rows.remove(Collections.min(rows));
        p.edit().putStringSet("drafts",rows).apply();
    }
}
