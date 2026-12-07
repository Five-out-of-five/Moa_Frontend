import { PolicyTable } from "@/components/common/PublicPolicyPage";
import { ACCESS_COOKIE_NAME } from "@/features/auth/cookie-session";

export function PrivacyRightsSections() {
  return (
    <>
      <section>
        <h2>제8조 (이용자의 권리와 행사 방법)</h2>
        <ol>
          <li>이용자는 언제든지 개인정보의 열람, 정정, 삭제, 처리 정지를 요구할 수 있습니다.</li>
          <li>
            권리 행사 방법:
            <ul>
              <li>서비스 안에서 직접: 계정 설정과 방별 프로필 수정, 회원 탈퇴</li>
              <li>그 외 요청은 운영팀에 전달할 수 있습니다.</li>
            </ul>
          </li>
          <li>법정대리인이나 위임받은 사람을 통해서도 행사할 수 있습니다.</li>
          <li>다른 법령에서 보관을 정한 정보는 삭제를 요구할 수 없습니다.</li>
        </ol>
      </section>
      <section>
        <h2>제9조 (개인정보의 안전성 확보 조치)</h2>
        <ol>
          <li>
            <strong>접근 통제:</strong>
            <ul>
              <li>관리자 기능은 관리자 권한 계정만 쓸 수 있습니다.</li>
              <li>관리자 조작 기록을 보관합니다.</li>
              <li>데이터베이스는 외부에서 직접 접속할 수 없게 막아 두었습니다.</li>
            </ul>
          </li>
          <li>
            <strong>암호화:</strong>
            <ul>
              <li>모든 통신은 HTTPS 로 암호화합니다.</li>
              <li>외부 연동 토큰은 암호화해 저장합니다.</li>
              <li>로그인 토큰은 스크립트로 읽을 수 없는 쿠키(HttpOnly, Secure)에 담습니다.</li>
            </ul>
          </li>
          <li><strong>비밀번호를 받지 않습니다:</strong> 소셜 로그인만 사용합니다.</li>
          <li><strong>최소 수집:</strong> 서비스에 필요한 항목만 받습니다.</li>
        </ol>
      </section>
      <section>
        <h2>제10조 (개인정보 자동 수집 장치의 설치·운영과 거부)</h2>
        <p>운영자는 로그인 상태를 유지하기 위해 쿠키를 씁니다.</p>
        <PolicyTable
          columns={["쿠키", "목적", "기간"]}
          rows={[
            [<code key="access-token-cookie">{ACCESS_COOKIE_NAME}</code>, "로그인 인증", "서버가 발급한 액세스 토큰 만료 시각까지"],
            ["refreshToken", "로그인 연장", "서버가 보내는 갱신 쿠키의 만료 시각까지"],
            ["JSESSIONID", "소셜 로그인 진행 중 상태 유지", "브라우저를 닫을 때까지"],
          ]}
        />
        <ol>
          <li>광고·행태 분석용 쿠키나 외부 분석 도구는 쓰지 않습니다.</li>
          <li>브라우저 설정에서 쿠키를 거부할 수 있습니다. 거부하면 로그인이 필요한 서비스를 이용할 수 없습니다.</li>
        </ol>
      </section>
      <section>
        <h2>제11조 (만 14세 미만 아동)</h2>
        <p>서비스는 만 14세 이상만 가입할 수 있습니다. 가입 화면에서 만 14세 이상 여부를 확인합니다.</p>
      </section>
      <section>
        <h2>제12조 (권익침해 구제 방법)</h2>
        <p>개인정보 침해에 대한 신고나 상담이 필요하면 아래 기관에 문의할 수 있습니다.</p>
        <PolicyTable
          columns={["기관", "연락처", "누리집"]}
          rows={[
            ["개인정보침해 신고센터 (한국인터넷진흥원)", "국번 없이 118", "privacy.kisa.or.kr"],
            ["개인정보 분쟁조정위원회", "1833-6972", "www.kopico.go.kr"],
            ["대검찰청 사이버수사과", "국번 없이 1301", "www.spo.go.kr"],
            ["경찰청 사이버수사국", "국번 없이 182", "ecrm.police.go.kr"],
          ]}
        />
      </section>
      <section>
        <h2>제13조 (개인정보 처리방침의 변경)</h2>
        <p>이 처리방침은 공개 베타 운영 기간에 적용됩니다. 내용을 추가·삭제·수정하면 시행 7일 전부터 서비스 공지로 알립니다. 이용자 권리에 중요한 변경이면 30일 전부터 알립니다.</p>
      </section>
    </>
  );
}
