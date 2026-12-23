# Focus

집중 시간과 휴식을 기록하는 iPhone(접으면 폰, 펼치면 태블릿 크기인 폴더블 포함)·Mac용 오프라인 포커스 타이머 PWA입니다.

## 주요 기능

- 집중·짧은 휴식·긴 휴식 타이머와 분 단위 조절
- 시작, 일시정지, 계속하기, 종료 및 실제 사용 시간 저장
- 과목과 작업 이름 기록
- 오늘 집중 시간, 완료 세션, 연속 기록 일수
- 최근 7일 차트와 일별 기록, 최근 세션 목록
- 집중(기본 30분)·휴식 기본 시간과 긴 휴식 주기 설정
- Timer at top: 타이머를 화면 위쪽에 배치(설정에서 켜고 끔)
- 완료 알림음, 진동, 자동 다음 세션
- 화면이 잠들지 않도록 지원되는 기기에서 Wake Lock 사용
- 기기 내부 자동 저장과 iCloud Drive용 JSON 백업·복원
- 베이비핑크 중심의 단일 라이트 테마, Lexend·Verdana, iPhone Safe Area
- Manifest, 버전 관리 서비스 워커, 오프라인 실행

## iCloud 저장 방식

iPhone Safari 웹앱은 사용자의 iCloud Drive를 데이터베이스처럼 자동으로 읽고 쓸 수 없습니다. Focus는 기록을 현재 기기의 IndexedDB에 자동 저장하고, **설정 → Save a backup file**에서 만든 JSON 파일을 공유 메뉴의 **파일에 저장**으로 iCloud Drive에 보관합니다. **Import a backup**로 다른 기기에서도 기록을 복원하거나 합칠 수 있습니다.

빌드 도구 없는 정적 앱입니다. `Published/focus/` 폴더 자체가 배포되는 실물입니다.

## GitHub Pages 배포

1. 이 폴더의 내용을 GitHub Public Repository 최상위에 올립니다.
2. **Settings → Pages → Source**를 **GitHub Actions**로 선택합니다.
3. `main` 브랜치에 올리면 테스트 통과 후 자동으로 배포됩니다.

로컬 검사는 `npm test`(Node 회귀 검사)와 `npm run test:syntax`로 실행합니다. 빌드 단계나 `node_modules` 설치가 필요 없습니다.

## 개인정보

동기화와 Journal을 켜지 않으면 과목, 작업 이름과 시간 기록은 외부로 전송되지 않습니다. 켜면 본인의 비공개 저장소에 과목·작업 이름을 포함해 올라갑니다. 백업 JSON에는 이 기록이 포함되므로 Public Repository에 업로드하지 마세요.
