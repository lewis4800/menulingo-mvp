# MenuLingo — 외국인 손님용 다국어 메뉴판 · DM 예약 빌더

미용실·네일샵·식당 사장님이 **한국어로만** 매장명과 시술/메뉴를 입력하면,
외국인 손님이 바로 보고 예약할 수 있는 **영어·일본어·중국어 모바일 메뉴판**과
**매장 비치용 QR 포스터(PNG)**, **인스타 프로필 바이오**를 만들어 주는 정적 웹앱입니다.

- 라이브: https://lewis4800.github.io/menulingo-mvp/
- 서버·DB·로그인 없음 — 생성한 메뉴판은 공유 링크(URL hash) 안에 통째로 담깁니다.
- GitHub Pages로 배포되어 슬립·콜드스타트가 없습니다.

## 기능

| 구분 | 내용 |
| --- | --- |
| 업종 데모 3종 | 명동 헤어살롱 / 성수 네일·래시 / 홍대 식당·카페 |
| 번역 사전 | 시술·메뉴 63종 + 옵션 문구(긴머리·추가금·리무버 등) 자동 매핑, 항목별 수동 수정 |
| 고객 메뉴판 | EN / 日本語 / 中文 탭, KRW → USD·JPY·CNY 참고가 토글, 예약금·노쇼·결제 안내 |
| 예약 동선 | 인스타 DM(영문 예약 양식 자동 복사 후 `ig.me/m/{handle}` 연결) · 구글 지도 길찾기 · WhatsApp · 카카오채널 |
| QR 포스터 | 1080×1350 PNG 즉시 다운로드(QR은 공유 링크를 인코딩) |
| 인스타 바이오 | 프로필 이름(30자)·바이오(150자) 자동 생성·복사 |
| 공유 | `https://…/#d=<payload>` — 새 탭에서 열면 고객용 메뉴판으로 바로 렌더 |
| SEO | OG/Twitter 카드, JSON-LD(`WebApplication`), `robots.txt`, `sitemap.xml` |
| 반응형 | 390px 모바일 가로 넘침 없음, 모바일에서는 빌더 아래에 폰 프리뷰 |

## 구조

```
index.html      빌더 + 랜딩 (한 화면)
styles.css      전체 스타일 (빌더 / 고객 메뉴판 / 포스터 UI)
data.js         번역 사전 63종, 옵션 문구, 안내 문구, 업종 카테고리, 데모 3종, UI 문자열
app.js          상태·URL 인코딩·메뉴 렌더·QR 포스터·예약 문구·라우팅
qrcode.js       QR 생성기 (qrcode-generator 1.4.4, MIT)
assets/og.png   1200×630 공유 카드
```

## 수정 방법

- **데모 내용**: `data.js`의 `PRESETS`(매장 정보·메뉴·안내)와 `CATS`, `DICT`를 고칩니다.
- **환율**: `data.js`의 `RATES` (KRW per 1 unit). 화면에는 "참고 환율"로 표기됩니다.
- **예약 문구**: `app.js`의 `bookingText()`.
- **카카오 버튼**: 빌더의 "카카오톡 채널 URL"에 `https://pf.kakao.com/_xxxx`를 넣으면 고객 화면에 버튼이 생깁니다.
- **배포**: `main` 브랜치에 push하면 GitHub Pages가 자동 반영합니다(1분 내). CSS/JS를 고칠 때는 `index.html`의 `?v=` 값을 올려 캐시를 갱신하세요.

## 문의

- 크몽: https://kmong.com/@Lewis중국어현지화
- 이메일: polo4800@naver.com
