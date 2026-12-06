# 운영 EC2 Docker 캐시 정리

프론트 배포는 EC2의 루트 디스크 여유 공간을 확인한 뒤 소스를 갱신하고 빌드한다. 여유 공간이 기준보다 적으면 배포를 중단한다. 기본값은 4096MiB다. 운영 빌드 전후 사용량을 측정한 뒤 프론트 레포의 Actions 저장소 변수 `FRONTEND_MIN_FREE_MIB`로 조정한다.

정기 정리는 매일 04:20 KST에 7일 이상 지난 dangling Docker 빌드 캐시를 정리한다. 캐시 정리에는 `docker builder prune`만 사용한다. 실행 중인 컨테이너, 롤백 이미지, 볼륨을 삭제하는 명령은 실행하지 않는다.

## 백엔드 배포와 잠금 공유

프론트, 백엔드, 정기 정리는 모두 EC2의 `ubuntu` 계정과 같은 잠금 파일을 사용해야 한다. 프론트 배포가 이미 사용하던 파일을 재사용한다. 백엔드 운영 워크플로의 EC2 원격 스크립트에도 아래 두 줄을 **소스 갱신과 Docker 빌드 전에** 추가한다. 수동으로 운영 이미지를 빌드할 때도 같은 잠금을 사용한다.

```bash
exec 9>> "$HOME/.moa-frontend-deploy.lock"
flock -w 120 9 || exit 1
```

배포가 잠금을 갖고 있으면 정기 정리는 해당 회차를 건너뛴다. 배포는 정리나 다른 배포가 잠금을 놓을 때까지 최대 120초 기다린다.

## 운영 EC2에 설치

**백엔드 운영 배포에도 같은 잠금이 적용된 것을 확인한 뒤** 실행한다. EC2의 프론트 소스가 이 파일들을 포함한 버전이어야 한다.

```bash
cd /home/ubuntu/Moa_Front
sudo install -D -m 0755 .github/scripts/prune-docker-build-cache.sh /usr/local/lib/moa/prune-docker-build-cache.sh
sudo install -m 0644 .github/systemd/moa-docker-cache-cleanup.{service,timer} /etc/systemd/system/
sudoedit /etc/default/moa-docker-cache-cleanup
```

설정 파일에 아래 값을 넣는다. `168h`는 기본값이며, 바꿀 경우 Docker가 지원하는 기간 형식으로 입력한다.

```dotenv
MOA_DOCKER_SHARED_LOCK_READY=1
MOA_DOCKER_CACHE_MAX_AGE=168h
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now moa-docker-cache-cleanup.timer
systemctl list-timers --all moa-docker-cache-cleanup.timer
```

첫 실행 후 `sudo journalctl -u moa-docker-cache-cleanup.service -n 100 --no-pager`에서 정리 전후 디스크 상태나 잠금으로 건너뛴 이유를 확인한다. `df -h /`와 `sudo docker system df`로 여유 공간과 Docker 사용량을 확인할 수 있다.
