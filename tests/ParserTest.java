package kr.bulyang.money.alerts;
class ParserTest {
    public static void main(String[] a){
        if(Parser.read("체크카드 승인 18,000원 잔액 99,000원")[1]!=18000L)throw new AssertionError();
        if(Parser.read("입금 2000원")[0]!=1||Parser.read("카드 승인 취소 12,300원")[0]!=2)throw new AssertionError();
        for(String s:new String[]{"이체 인증번호 123456 1,000원","결제 예정 12,000원","광고 100원 승인","승인 1,000원 500원","출금 실패 3,000원","알림 내용 숨김","인증 123456","승인 0원"})
            if(Parser.read(s)!=null)throw new AssertionError();
        if(Parser.index("com.unknown")!=-1)throw new AssertionError();
        System.out.println("Parser checks passed");
    }
}
