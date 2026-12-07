import type { Metadata } from "next";

import { PolicyTable, PublicPolicyPage } from "@/components/common/PublicPolicyPage";
import { BETA_PRIVACY_RETENTION_NOTICE } from "@/features/auth/consent-copy";

import { PrivacyRightsSections } from "./PrivacyRightsSections";

export const metadata: Metadata = { title: "개인정보 처리방침", robots: { index: false } };

export default function PrivacyPage() {
  return (
    <PublicPolicyPage title="개인정보 처리방침">
      <p>모아 운영팀(이하 “운영자”)은 모아(MOA) 서비스(이하 “서비스”)를 운영하면서 「개인정보 보호법」에 따라 이용자의 개인정보를 보호하고, 관련 고충을 빠르게 처리하기 위해 다음과 같이 개인정보 처리방침을 둡니다.</p>
      <section>
        <h2>제1조 (개인정보의 처리 목적)</h2>
        <p>운영자는 다음 목적으로만 개인정보를 처리합니다. 목적이 바뀌면 미리 동의를 받는 등 필요한 조치를 합니다.</p>
        <ol>
          <li><strong>회원 가입과 관리:</strong> 소셜 로그인으로 본인 확인, 회원 식별, 중복 가입 방지, 탈퇴 후 재가입 관리</li>
          <li>
            <strong>서비스 제공:</strong>
            <ul>
              <li>협업 방(워크스페이스) 개설·참여</li>
              <li>아이디어 카드, 업무 보드, 투표, 채팅, 파일 공유, 알림</li>
              <li>브리핑, AI 보조 기능(문장 다듬기, 의견 충돌 감지, 요약, 절충안 제안, 협업 어시스턴트)</li>
            </ul>
          </li>
          <li>
            <strong>서비스 운영과 보안:</strong>
            <ul>
              <li>부정 이용 방지, 신고 처리, 이용 정지 등 운영 정책 집행</li>
              <li>관리자 조작 기록</li>
              <li>서비스 이용 통계(일별 활성 사용자 수 등 집계값)</li>
            </ul>
          </li>
        </ol>
      </section>
      <section>
        <h2>제2조 (처리하는 개인정보 항목과 수집 방법)</h2>
        <h3>1. 회원 가입 시 (필수)</h3>
        <p>선택한 소셜 로그인 제공자에게서 소셜 계정 고유 식별자, 이메일, 이름 또는 닉네임을 받습니다.</p>
        <p>약관·개인정보 수집 및 이용 동의 일시를 기록합니다. 연령 확인을 저장하는 가입 API가 적용되면 만 14세 이상 확인 여부도 기록합니다.</p>
        <h3>2. 서비스 이용 중 이용자가 직접 입력하거나 생성하는 정보</h3>
        <ul>
          <li><strong>방별 프로필:</strong> 닉네임, 프로필 이미지 (선택)</li>
          <li>
            <strong>작성 콘텐츠:</strong>
            <ul>
              <li>아이디어 카드, 댓글, 반응</li>
              <li>업무(제목·설명·담당자·마감일)</li>
              <li>투표와 투표 참여 내역</li>
              <li>채팅 메시지</li>
              <li>업로드한 파일</li>
              <li>기분 상태 표시</li>
              <li>AI 어시스턴트와 나눈 대화</li>
            </ul>
          </li>
          <li><strong>신고:</strong> 신고 사유, 상세 내용, 신고 시점의 대상 내용</li>
          <li><strong>외부 연동 (방에서 설정한 경우):</strong> 슬랙 Webhook 주소, 노션 연동 토큰. 암호화해 저장합니다.</li>
        </ul>
        <h3>3. 서비스 이용 과정에서 자동으로 생성되는 정보</h3>
        <ul>
          <li>최근 로그인 일시, 일별 접속 여부</li>
          <li>접속 상태(온라인 여부). 실시간 연결 중에만 일시적으로 보관합니다.</li>
          <li>서비스 이용 기록, 알림 수신·읽음 기록</li>
          <li>AI 기능 호출 기록(기능 종류, 사용량)</li>
          <li>이용 정지 이력</li>
          <li>관리자가 조작할 때: 관리자 계정의 접속 IP</li>
          <li>로그인 유지를 위한 쿠키 (제10조)</li>
        </ul>
      </section>
      <section>
        <h2>제3조 (개인정보의 보유·이용 기간)</h2>
        <p>{BETA_PRIVACY_RETENTION_NOTICE} 아래 항목별 기간과 처리 기준은 베타 일괄 파기일 전까지 적용됩니다.</p>
        <PolicyTable
          columns={["정보", "보유 기간", "이유"]}
          rows={[
            ["회원 식별 정보 및 가입 동의 기록", "2026년 12월 18일까지", "회원 식별, 가입 관리, 부정 이용 방지"],
            ["방별 닉네임·프로필 이미지", "방에서 나가거나 탈퇴할 때 즉시 삭제", "—"],
            ["작성한 카드·메시지 등 콘텐츠", "베타 기간 중에는 방이 삭제될 때까지", "다른 참여자와 함께 쓴 협업 기록입니다. 탈퇴하면 작성자는 ‘탈퇴한 유저’로 표시됩니다."],
            ["알림", <>생성 후 <strong>90일</strong></>, "—"],
            ["브리핑용 활동 기록", <><strong>30일</strong></>, "—"],
            ["첨부하지 않고 남은 업로드 파일", <>업로드 후 <strong>1일</strong></>, "—"],
            ["방 참여 요청", <><strong>7일</strong> 뒤 만료</>, "—"],
          ]}
        />
        <p>법령에서 보관을 정한 경우에는 그 기간 동안 보관합니다.</p>
      </section>
      <section>
        <h2>제4조 (개인정보의 파기 절차와 방법)</h2>
        <ol>
          <li><strong>절차:</strong> 보유 기간이 끝나거나 처리 목적을 이루면 지체 없이 파기합니다. 베타 기간에 수집한 회원 개인정보는 2026년 12월 18일에 일괄 파기합니다.</li>
          <li>
            <strong>방법:</strong>
            <ul>
              <li>전자 파일: 복구할 수 없는 방법으로 삭제합니다.</li>
              <li>저장소에 올린 파일: 저장소에서 객체를 삭제합니다.</li>
              <li>종이 문서: 만들지 않습니다.</li>
            </ul>
          </li>
          <li><strong>방을 삭제한 경우:</strong> 그 방의 카드·업무·투표·채팅·파일을 함께 삭제합니다. 삭제한 방은 복구할 수 없습니다.</li>
        </ol>
      </section>
      <section>
        <h2>제5조 (개인정보의 제3자 제공)</h2>
        <p>운영자는 이용자의 개인정보를 제1조의 목적 범위에서만 처리합니다. 이용자의 동의나 법률의 특별한 규정이 없으면 제3자에게 제공하지 않습니다.</p>
        <p>이용자 요청에 따른 전송은 다릅니다. 방 관리자가 슬랙 또는 노션 연동을 켜면, 그 방의 해당 내용(예: 회의 요약)이 방에서 지정한 슬랙 채널이나 노션 페이지로 전송됩니다. 연동은 방 설정에서 언제든 끌 수 있습니다.</p>
      </section>
      <section>
        <h2>제6조 (개인정보 처리 위탁)</h2>
        <p>운영자는 서비스 제공을 위해 다음과 같이 처리를 위탁합니다.</p>
        <PolicyTable
          columns={["수탁자", "위탁 업무"]}
          rows={[
            ["Amazon Web Services, Inc.", "서버·데이터베이스·파일 저장소 운영, 콘텐츠 전송(CDN)"],
            ["Google LLC", "AI 기능 처리(Gemini API)"],
          ]}
        />
        <p>위탁 계약에서 개인정보 보호 의무를 정하고, 수탁자가 개인정보를 안전하게 처리하는지 관리합니다.</p>
      </section>
      <section>
        <h2>제7조 (개인정보의 국외 이전)</h2>
        <p>AI 기능을 이용할 때 아래와 같이 개인정보가 국외로 이전됩니다.</p>
        <PolicyTable
          columns={["항목", "내용"]}
          rows={[
            ["이전받는 자", <>Google LLC (연락처 <a className="text-primary underline" href={"https://support.google.com/policies"}>Google 정책</a>)</>],
            ["이전 국가", "미국 등 Google 데이터센터 소재 국가"],
            ["이전 일시와 방법", "AI 기능을 쓸 때 암호화 통신으로 전송"],
            ["이전 항목", "기능 처리에 필요한 콘텐츠(카드·댓글·업무·투표·채팅 내용 등)와 작성자 표시 이름"],
            ["목적", "AI 기능 제공"],
            ["보유 기간", "적용되는 Google 서비스 약관과 이용 설정에 따릅니다."],
          ]}
        />
        <ul>
          <li><strong>거부 방법:</strong> AI 기능은 쓰지 않을 수 있습니다. 계정 설정에서 문장 다듬기를 끌 수 있습니다.</li>
          <li><strong>거부하면:</strong> 해당 기능만 이용할 수 없고, 나머지 서비스는 그대로 이용할 수 있습니다.</li>
          <li>서버·데이터베이스·파일 저장소는 AWS 서울 리전(대한민국)에 있습니다.</li>
        </ul>
      </section>
      <PrivacyRightsSections />
    </PublicPolicyPage>
  );
}
