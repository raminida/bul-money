package kr.bulyang.money.alerts;
import java.util.regex.*;
final class Parser {
    static final String[] SOURCES={"com.shinhan.sbanking","com.shcard.smartpay","viva.republica.toss","com.hyundaicard.appcard","com.kakaopay.app"};
    static final String[] NAMES={"신한은행","신한카드","토스뱅크","현대카드","카카오페이"};
    static final String[] TYPES={"지출","수입 후보","환불","이체","카드대금"};
    private static final Pattern FORBIDDEN=Pattern.compile("인증|비밀|인출코드|보안|로그인|otp|일회용|코드|승인번호|예정|예상|광고|이벤트|한도|거절|실패|요청|포인트|password|passcode|verify|verification|인증서",Pattern.CASE_INSENSITIVE);
    private static final Pattern MONEY=Pattern.compile("(?<![0-9,])([1-9][0-9]{0,2}(?:,[0-9]{3}){1,3}|[1-9][0-9]{0,11})\\s*원(?![0-9])");
    static int index(String pkg){for(int i=0;i<SOURCES.length;i++)if(SOURCES[i].equals(pkg))return i;return -1;}
    // Only return a tentative category and one won amount. Never serialize the input.
    static long[] read(String text){
        if(text==null||text.length()>400||FORBIDDEN.matcher(text).find())return null;
        text=text.split("잔액|잔고|누적|사용가능|결제가능",2)[0];
        int kind;
        if(text.contains("취소")||text.contains("환불"))kind=2;
        else if(text.contains("카드대금")||text.contains("카드결제대금"))kind=4;
        else if(text.contains("입금")||text.contains("받았"))kind=1;
        else if(text.contains("이체")||text.contains("송금")||text.contains("보냈")||text.contains("충전"))kind=3;
        else if(text.contains("출금")||text.contains("승인")||text.contains("결제")||text.contains("사용하셨"))kind=0;
        else return null;
        Matcher m=MONEY.matcher(text);
        if(!m.find())return null;
        long value=Long.parseLong(m.group(1).replace(",",""));
        if(m.find())return null;
        return new long[]{kind,value};
    }
}
