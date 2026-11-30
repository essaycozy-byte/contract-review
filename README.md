# 동일 Legal Check (테스트 버전)

발송·체결 전 법무 사전검토 도구.

계약서 PDF를 왼쪽에 띄워 두고 오른쪽에서 질문하면, Claude가 답변마다 **근거 조항과 페이지**를 붙여 줍니다. 근거를 누르면 원문의 해당 구절로 이동해 하이라이트합니다. **주요 조건 검토** 버튼을 누르면 법무팀 체크리스트를 한 번에 검토해 표로 정리합니다.

문서 유형(상단 선택)마다 체크리스트와 검토 관점이 바뀝니다: 공사도급계약서 / PF 대출약정·책임준공확약 / 분양·임대 광고·광고 문자(발송 전) / 공문·내용증명(발송 전) / 사업계획서·수주 검토. PDF가 아닌 문자 광고·공문 초안은 **텍스트 붙여넣기**로 넣습니다.

> 계약서 PDF는 사용자가 직접 올립니다. 올린 파일은 서버에 저장되지 않고, 텍스트만 AI 검토를 위해 Claude API로 전송됩니다.

## 구성

```
docs/      화면 (GitHub Pages로 공개)
  index.html          화면 전체
  config.js           중계 서버 주소 설정  ← 배포 후 수정
  checklists.js       주요 조건 검토 체크리스트(항목·세부 확인 포인트·판단 기준)
  pdf.min.js 등        PDF 뷰어(pdf.js 3.11.174, Apache-2.0)
  cmaps/              한글 비내장 폰트 PDF용 문자표
worker/    중계 서버 (Cloudflare Worker)
  worker.js           API 키를 숨기고 Claude 호출을 대신 전달
  wrangler.toml       설정
```

```
사용자 브라우저 ──(접속코드)──▶ Cloudflare Worker ──(API 키)──▶ Claude API
     ▲
GitHub Pages (화면)
```

API 키는 **Worker의 비밀값에만** 저장됩니다. 이 저장소(공개)에는 키가 들어가지 않습니다.

## 설치 순서

### 1. 화면 공개 (GitHub Pages)
저장소 **Settings → Pages → Build and deployment**에서 Source를 `Deploy from a branch`, Branch를 `main` / `/docs`로 지정합니다. 몇 분 뒤 `https://essaycozy-byte.github.io/<저장소이름>/` 주소가 생깁니다.

### 2. Anthropic API 키 발급
[console.anthropic.com](https://console.anthropic.com)에서 본인 계정으로 결제를 등록하고 API 키를 만듭니다. **월 사용 한도(spend limit)를 꼭 설정**해 두세요.

### 3. 중계 서버 배포 (Cloudflare Worker, 무료 요금제로 시작 가능)
PC에 Node.js가 설치되어 있어야 합니다.

```bash
cd worker
npx wrangler login                          # Cloudflare 계정으로 로그인
npx wrangler kv namespace create USAGE      # 출력된 id를 wrangler.toml의 [[kv_namespaces]]에 넣고 주석 해제
npx wrangler secret put ANTHROPIC_API_KEY   # 2번의 API 키 붙여넣기
npx wrangler secret put ACCESS_CODE         # 직원들에게 알려줄 접속코드 정하기
npx wrangler deploy                         # 끝나면 https://contract-review.<계정>.workers.dev 주소가 나옴
```

### 4. 화면에 서버 주소 연결
`docs/config.js`의 `workerUrl`에 3번에서 받은 주소를 넣고 커밋합니다.

### 5. 테스트 사용자 안내
Pages 주소와 접속코드를 테스트할 사람에게만 공유합니다. 처음 접속할 때 접속코드를 한 번 입력하면 그 브라우저에 저장됩니다.

## 보호 장치와 설정값 (`wrangler.toml`)

| 항목 | 기본값 | 설명 |
|---|---|---|
| 접속코드 `ACCESS_CODE` | (비밀값) | 틀리면 호출 불가. 바꾸려면 `secret put` 다시 실행 |
| 허용 사이트 `ALLOWED_ORIGINS` | `https://essaycozy-byte.github.io` | 다른 사이트의 브라우저에서 오는 호출 차단 |
| 1인(IP) 하루 한도 `DAILY_LIMIT_PER_IP` | 60회 | KV 연결 시 작동 |
| 전체 하루 한도 `DAILY_LIMIT_TOTAL` | 1000회 | KV 연결 시 작동 |
| 모델 `MODEL` | `claude-sonnet-5-5` | 화면에서 바꿀 수 없음 |

- 접속코드가 유출되면 코드를 바꾸면 됩니다. 비용 사고를 막는 최종 안전장치는 2번의 **월 사용 한도**입니다.
- Cloudflare 무료 요금제는 KV 쓰기 횟수에 하루 한도가 있으니, 사용자가 늘면 요금제를 확인하세요.

## 사용 전 확인 사항
- 화면에 올린 PDF의 텍스트는 Claude API로 전송됩니다. 실제 입찰·계약 문서를 올리기 전에 해당 계약의 **비밀유지 조항**과 회사 보안 기준을 확인하세요. 수분양자 등 개인정보가 들어 있는 문서는 개인정보를 가린 뒤 사용하는 것을 권장합니다.
- AI 검토 결과는 초안입니다. 근거 버튼으로 원문을 확인하고 최종 판단은 법무 검토자가 합니다.
- 스캔본(이미지) PDF는 텍스트가 없어 AI 검토가 되지 않습니다.
