# 广外大学城 · 3D 校园地图

Three.js + Vite + 原生 JavaScript 的课程项目，支持立体地图、校园漫游、地点搜索、路线参考和历史卫星图层。地图前端可独立展示，图文反馈由同站点的 Node.js 服务接收。

**交接基线为 2026-12-13。** 已接入地图纠错与照片上传。完整部署请使用「校园地图-含反馈服务.zip」，无需数据库、账号或在线地图密钥。位置和建筑尺寸未经实地测绘。

## 接手后先做什么

1. 按下文启动开发服务，确认首页图书馆、钟楼和两座足球场正常显示。
2. 先看下方[本次交接](#本次交接)，再看[上一版性能验证](docs/verification/final-polish.md)。历史报告只代表当时的版本。
3. 修改前查看[维护入口](#维护入口)和[关键维护约定](#关键维护约定)，区分原始缓存、生成数据与独立精修模型。
4. 修改后运行对应检查并重新构建；正式交付前更新带反馈服务的部署包。

项目源码保存在 [Serendipity-of-see/gdufs-campus](https://github.com/Serendipity-of-see/gdufs-campus)。仓库包含前后端源码、发布数据、测试及当前数据重建所需的输入。用户反馈和实拍照片仅保存在服务器，禁止提交到公开仓库。历史脚本使用的旧瓦片、部分早期 OSM 缓存、临时渲染图、`.backups/` 参考资料和部署压缩包留在本地。

## 本次交接

- **演示纠错**　点建筑或标签，选择“反馈此处问题”。也可用顶部“反馈”按钮（手机上为对话气泡），选择“地图选点”标记无名称的道路。上传成功后按编号前八位核对[服务器记录](#地图反馈与完整部署)。

- **演示图书馆**　点击地图上的“图书馆”，依次切换“正门”“临湖”“屋顶”。选择“从这里漫游”后沿中间台阶前进，可近看门廊，室内未建模。窄屏会自动收起路线面板，点面板标题右侧的箭头可展开。
- **演示 A 座通行**　选择“A座门 → 钟楼”并自动前往，路线约 203 米，从南侧台阶进入 A 座一楼架空层，穿过柱间通道到达钟楼庭院。反向也可通行。以学生服务大厅为起点到钟楼约 141 米。距离按模型路网计算。
- **检查建筑近景**　依次选择“北苑1栋”“10栋”“教学楼E座”“实验楼C区”。宿舍近景可检查楼号、阳台和天井，E 座从湖侧看折返楼梯，实验楼可检查外廊与顶层高窗。
- **演示其他路线**　从 A 座门到真草场，路线沿西侧校道经过篮球场和假草场，再过桥到西看台南端。图书馆到师苑 1 栋可检查下沉广场和生活区坡道。
- **改路先看**　`tools/campus_alignment.py` 负责广外西路与生活区边界、教学楼 A 座穿行及东侧步道、C 座转角、图书馆轮廓、球场桥及正门广场接线。先更新源数据生成逻辑，再重建和审计。不要直接编辑发布 JSON。
- **复验范围**　117 段地面道路按宽度检查，建筑底层轮廓重叠为 0。另用 3,087 条高 1.65 米的射线检查道路中心及两侧，包括楼梯、门柱和看台等模型。61 个可导航地点共有 3,660 个有方向的起终点组合，3,640 条实走到达，20 个组合共用落点。巡检在模型内以 0.05 秒步长模拟，不能证明现实道路开放。
- **回退资料**　当前机器的 `.backups/library-upgrade/` 保存改动前的前端源码、发布数据、静态包和参考照片。更换电脑时需另行移交，线上部署无需该目录。

## 环境与启动

交接机器已验证：Windows PowerShell、Node.js **24.15.0**、Python **3.12.4**。锁文件当前安装 Three.js **0.170.0**、Vite **5.4.21**，使用 `npm ci` 按锁文件安装。Python 仅在重建、审计数据时需要，日常前端开发和部署不需要 Python。

在含 `package.json` 的项目根目录执行：

```powershell
npm ci
npm run dev
```

默认开发地址为 [http://localhost:5173/](http://localhost:5173/)，以终端输出为准；端口占用时可能顺延。Windows 若拦截 `npm.ps1`，将命令中的 `npm` 改为 `npm.cmd` 即可。

不能直接双击 `index.html`，必须通过 HTTP 加载模块和数据。首次安装依赖需要联网；正常浏览使用项目内的缓存数据和参考影像，无需在线地图服务。

| 命令 | 用途 |
|---|---|
| `npm run dev` | 开发服务，源码修改后自动更新 |
| `npm test` | JavaScript 回归测试 |
| `npm run check:routes` | 检查地面道路的三维遮挡并遍历预设地点间的自动漫游路线 |
| `npm run test:coverage` | 查看已加载模块覆盖率，不能据此推断整个应用覆盖率 |
| `npm run build` | 生成或覆盖 `dist/` 生产文件 |
| `npm run preview` | 检查 `dist/`，默认端口 4173 |
| `npm start` | 同时提供生产地图和反馈接口，默认仅在本机 4173 端口监听 |

**`preview` 不会随源码或 `public/` 修改自动重建。** 检查发布效果前先 build，再刷新预览。

## 地图反馈与完整部署

**已打包的服务器版本**　如果使用下文生成的 `校园地图-含反馈服务.zip`，请先解压到站点目录。使用 Node.js 24，在解压后的 `package.json` 同级目录运行以下命令。包内已有构建结果，无需再次构建。请在目标系统安装依赖，保留可选依赖，以便 sharp 加载对应平台的图片处理组件。

```powershell
npm ci --omit=dev
npm start
```

**源码运行**　在项目根目录依次执行 `npm ci`、`npm run build`、`npm start`。默认打开 [本机地图](http://127.0.0.1:4173/)。更新构建后重启生产服务。开发和预览命令也接收反馈，与生产服务默认共用存储位置。预览与生产不要同时占用 4173。

**服务器记录**　默认保存在运行服务的用户主目录下的 `.gdufs-campus/feedback/`。每条反馈一个 UUID 目录，`feedback.json` 含编号、UTC 时间、地点、描述、地点 ID、位置及照片清单。照片为同目录下的 `photo-1.jpg` 等文件。网页只提供提交入口，管理员直接在服务器上查看，没有公开下载和列表接口。查看本机最新记录可运行以下 PowerShell 命令。

```powershell
Get-ChildItem "$HOME/.gdufs-campus/feedback" -Directory |
  Sort-Object LastWriteTime -Descending | Select-Object -First 10 Name, LastWriteTime
```

- 已知地点自动关联地点 ID 和模型位置。点击地面按水平面估算坐标，漫游中默认取当前模型位置。位置为校园局部米制 `[东, 北]`，不采集手机 GPS。手填非预设地点时可没有坐标。
- 问题地点必填，描述和照片至少一项。描述最多 1000 字，最多 3 张 JPG、PNG、WebP，每张最大 8 MB、5200 万像素。服务器解码后校正方向、移除 EXIF 并转存 JPEG，长边不超过 2560 像素。请避免上传敏感内容，管理员需按需备份并清理过期记录。
- 可在启动前设置 `FEEDBACK_DIR` 为项目目录外的私有可写持久目录，容器部署时挂载持久卷。通过 `HOST` 和 `PORT` 指定监听地址和端口。默认仅监听 `127.0.0.1`，对外提供服务时建议通过 HTTPS 反向代理，保留原始 Host（含非默认端口），允许 25 MB 请求体。接口只接受 `POST /api/feedback`，表单类型为 `multipart/form-data`，字段为 `location`、`description`、`placeId`、`position` 和可重复的 `photos`。仅当保存完成后才返回 201 和编号。
- 服务每进程同时处理最多 3 条反馈，同一连接来源地址每分钟最多 12 次提交。代理后的用户可能共用该额度。对公网应另配代理限流和磁盘容量监控。服务不自动删除记录。
- 若已有静态站点，请把站点相对路径 `./api/feedback` 反向代理至 Node 服务的 `/api/feedback`，其余文件可继续由原站点托管。仅上传静态文件时，地图和导航能正常用，反馈提交会提示服务不可用。

## 静态部署与交接产物

```powershell
npm test
npm run check:routes
npm run build
npm run preview
```

默认预览地址为 [http://localhost:4173/](http://localhost:4173/)。部署时上传 **`dist/` 内的全部内容**，包括 `index.html`、`assets/` 和 `data/`，站点根目录指向这些文件所在目录。Vite 使用相对资源路径 `base: './'`，支持放在子目录下。反馈接口需按上节配置。

根目录 `校园地图-静态部署.zip` 是交接时的生产包，**不含开发源码或数据重建工具**。后续修改不会自动更新压缩包，需要重新生成：

```powershell
npm run build
Compress-Archive -Path .\dist\* -DestinationPath '.\校园地图-静态部署.zip' -Force
Compress-Archive -Path dist,server,package.json,package-lock.json,README.md -DestinationPath '.\校园地图-含反馈服务.zip' -Force
```

交付完整功能使用含反馈服务的包。继续开发还需交付项目源码。两个包都不含用户反馈记录。

## 地标细化与位置修复

- 图书馆独立建模。主立面参考[广外图书馆照片](https://lib.gdufs.edu.cn/info/1133/6625.htm)和[学校全景图](https://www.gdufs.edu.cn/images/22/library.jpg)，临湖侧参考[广外校友照片](https://gw-alumni.gdufs.edu.cn/upload/gdufs/aa49b56015e411eba3f944850072fbc2.jpg)。屋面与后侧轮廓结合缓存卫星图估建，穹顶、设备、材质和构件尺寸为近似。
- 按实拍细化钟楼和部分教学立面，结合卫星图核对教学楼群，并重做图书馆旁广场铺装及真草场西侧看台。详见 [地标照片与模型核验](docs/verification/landmark-detail.md)。
- 细化圆形体育馆、大会堂、艺术楼、办公楼、湖边教学组团、宿舍及主要入口。实拍依据及卫星图推断见 [主要建筑模型核验](docs/verification/main-buildings.md)。
- 根据学生导览、考试中心地图与实拍补齐 10 个楼名、3 个教学翼标签，并细化 A 栋、艺术楼、学生活动中心等地标。详见 [楼名与实景核验](docs/verification/photo-naming.md)。
- 参照 2026 年校方导览补齐友苑、师苑和楼名别称；南苑 7、8、9、11 栋按卫星图重画，恢复四处内庭院，并统一走廊立面。
- 钟楼改为教学区连体钟楼，模型、标签共用一份地标坐标；学校公告确认其位于教学楼 B 座五楼楼顶。具体平面位置仍为约 20 米精度的估计。
- 依据历史卫星图重描教学楼 A 栋的连续屋面，细化南侧架空门厅和台阶；语心湖边教学楼组团统一廊带、栏杆和柱列，并细化外露折返楼梯。全校模型共保留 23 处内庭院。
- 重描教学楼 C、D 栋屋面与 D 栋内院，补屋顶格架与 C—D 架空连廊；走到连廊时可从柱间通过。
- 8 个附翼或附属轮廓（含 C—D 连廊）共用主楼地点；补画 12 段校道和步道。详见 [航拍参考与道路核验](docs/verification/aerial-review.md)。
- 用航拍和高位实拍复核语心湖三座桥，补石拱、桥墩与镂空栏杆，并按卫星图补画实验楼临湖通道。
- 两个足球场分别与对应跑道共用中心和长轴；草坪、划线、球门一同对齐，并留出跑道空间。尺寸按缓存轮廓拟合，不能作为实测标准场尺寸。
- 下沉广场补三段台阶、休息平台、花池、石墙、双洞口、地下通道和生活区坡道，支持手动漫游；篮球场补红绿铺装、划线、蓝色篮架及留有通行开口的围网。
- 修正最近路网节点查找、吸附范围、跨层道路误接、水面碰撞和自动漫游状态。自动漫游遇模型障碍会暂停提示。
- 增加全校总览、正俯视、朝北、缩放、图层开关、比例尺与移动端布局。
- 收尾优化：加速漫游碰撞网格构建，缓存静态阴影与标签布局，释放替换路线的标记资源；修复地点搜索提示文字点击、卫星图叠加下沉广场及球场边缘树冠侵入问题。验证与本机性能对照见 [收尾验证](docs/verification/final-polish.md)。

当前数据包括 39 处有名建筑（47 个轮廓，含附翼）、70 个可查看地点、39 处运动区域，路网有 2,733 个节点和 2,767 条边。

上一版本机同进程单次碰撞网格构建约从 **3.6 秒降至 0.14 秒**；1,008,000 个网格中心采样点与旧版结果一致。此结果仅代表碰撞网格构建，不是整体加载时间或帧率承诺。

## 操作

| 操作 | 桌面 | 手机 |
|---|---|---|
| 地图 | 左键平移、右键旋转、滚轮缩放 | 单指平移、双指缩放与旋转 |
| 地点详情 | 点击名称或建筑 | 同左 |
| 选起终点 | 路线面板输入名称搜索 | 同左 |
| 漫游 | WASD / 方向键移动，拖拽转向，Shift 加速 | 左下摇杆移动，右侧拖拽转向 |
| 自动前往 | 选择起点和终点，进入漫游后点击自动前往 | 同左 |
| 对照卫星图 | 勾选卫星参考；可关闭建筑和绿化，切换正俯视 | 同左 |

手动移动会接管自动漫游。到达提示指道路参考点，不代表进入建筑。校门开放时间和实际通行权限未实时核实。

推荐演示顺序：图书馆 → 钟楼与教学楼 A 栋 → 下沉广场及生活区入口 → 篮球场与两座足球场 → 图书馆到篮球场的路线规划与漫游 → 卫星图层对照。“仅查看”地点不能作为路线起终点。

## 数据来源与精度

public/data/campus.json 是发布数据。平面为局部米制坐标，x 向东、y 向北；Three.js 使用 [x, 高度, -y]。数据原点见 meta.originLatLon。

- OSM 缓存提供命名建筑轮廓、道路节点与标签、校园边界、运动场信息；它是社区地图数据，不等同于学校实测资料。
- 高德缓存瓦片通过颜色分割补充轮廓，转换 GCJ-02 至 WGS84 后与 OSM 对齐；像素分割仍有误差。
- 图书馆的局部平面 `localXZ` 与地图轮廓 `poly` 同源。模型按 `LIBRARY_ROT_Y` 旋转，拾取与碰撞使用投影后的轮廓。原模型源码保留作兼容回退。
- 卫星参考为既有 Esri World Imagery 缓存，拍摄及获取日期未记录，只用于目视对照。
- 建筑高度、立面、树木、路灯、桥与门的部分细节为估计或程序化示意。没有完成全校实地测绘。

钟楼依据：

- 广外官网《钟楼》，2022-12-22：https://www.gdufs.edu.cn/info/1354/59036.htm
- 广外《大学城校区B座指针型墙钟更换项目询价公告》，2023-06-20：https://www.gdufs.edu.cn/info/1007/60227.htm

道路沿用 OSM 节点连接，桥与隧道在平面上交叉时不会自动连通。首批 12 段补画道路中 3 段接入主路网，后续另接入球场桥、正门广场步道、A 座门至台阶的步道和架空层通道。下沉广场的台阶、通道与生活区坡道可供跨区路线经过，两端的广场标签仍为仅查看。孤立跑道和未连通支路不作为地点吸附目标。

**尚存限制**　自动巡检覆盖预设可导航地点之间的模型路线。从任意位置手动移动后再发起导航，走向最近道路节点的直线仍可能遇到障碍，程序会暂停。路线参考点可能由多个地点共用，部分路线会绕行。校门、通道的实际开放情况需现场确认。

## 重建与校验

直接运行前端不需要重建数据。生成流程为：

```text
tools/ 原始数据与地图缓存
  → repair_data.py + coordinates.py + road_network.py + aerial_review.py + campus_alignment.py
  → public/data/campus.json + public/data/reference.jpg
  → npm run build → dist/ → npm start（或静态站点配反馈反向代理）
```

需要修改数据时，在项目根目录执行下列步骤。依赖安装可能需要联网，数据重建本身使用本地缓存：

```powershell
# 仅首次配置 Python 环境时执行这两行
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r tools/requirements.txt

# 数据修改后执行
$env:PYTHONUTF8='1'
.\.venv\Scripts\python.exe -X utf8 tools/repair_data.py
.\.venv\Scripts\python.exe -X utf8 tools/audit_data.py
.\.venv\Scripts\python.exe -X utf8 -m unittest discover -s tests -p 'test_*.py'
npm test
npm run check:routes
npm run build
```

- tools/campus.json 是保留的原始提取数据，repair_data.py 生成 public/data/campus.json 和本地参考影像。
- tools/build_campus.py 是历史提取脚本；不要直接把其输出覆盖到发布目录，那会绕过修复步骤。
- tools/coordinates.py 负责缓存瓦片坐标转换；tools/road_network.py 保留真实道路连接关系；tools/aerial_review.py 记录手工核对的建筑轮廓、附翼归属和步道。
- 审核产物：docs/verification/data-audit.json 与 satellite-overlay.jpg。
- 修复前备份：.backups/before-repair-20261209.zip。

保留完整 `tools/` 最稳妥，尤其不要遗漏 `campus.json`、`gdufs_amap.png`、`gdufs_sat.png` 和 `osm2/`。`audit_data.py` 当前使用 `C:/Windows/Fonts/msyh.ttc` 绘制中文；在其他系统运行审计前需要调整字体路径，前端部署不受此限制。

交接时 **71 项 JavaScript 测试、4 项 Python 测试、数据审计及生产构建通过**。当前审计无无效建筑多边形、无未归属轮廓、无超过 5 平方米的建筑重叠，两座足球场分别位于对应跑道内并居中。这些检查不证明所有路线实地可通行。项目未配置 TypeScript、ESLint 或 Python 静态类型检查。

## 维护入口

```text
src/main.js          场景组装、模式切换、导航事件、渲染循环
src/core/            场景、坐标、几何、材质、地点及共享布局
src/world/           建筑、地标、道路、运动场和装饰模型
src/modes/           俯视控制、漫游与碰撞
src/nav/             路网寻路与路线渲染
src/ui/              搜索、详情、标签、地图工具、反馈表单和摇杆
server/              生产服务、反馈接收与照片处理、前后端共用限制
src/style.css        桌面与手机布局
public/data/         浏览器实际读取的发布数据和影像
tools/               原始缓存、修复、坐标转换与审计脚本
tests/               JavaScript / Python 回归测试
docs/verification/   证据、核验记录与机器审计
```

| 目的 | 文件 |
|---|---|
| 图书馆建模、门前台阶与取景 | `src/world/libraryDetail.js`、`src/main.js` 的 `libraryView`。原版 `src/world/library.js` 保持不变 |
| 场馆、教学及办公组团、宿舍 | src/world/buildings.js、src/world/venues.js、src/world/campusBlocks.js |
| 校办公楼、院系办公楼坡顶与门廊 | src/world/office.js |
| 校名墙、校名石与校门缺口 | src/world/gateLandmark.js、src/world/boundary.js |
| 钟楼、教学楼翼、铺装、看台 | src/world/clockTower.js、src/world/teachingWing.js、src/world/plaza.js、src/world/grandstand.js |
| 下沉广场、两侧入口及地下通道 | src/world/sunkenPlaza.js |
| 树与桥 | src/world/decor.js |
| 足球场划线与球门 | src/world/sports.js |
| 篮球场划线、篮架与围网 | src/world/basketball.js |
| 数据纠偏与球场/跑道配准 | tools/repair_data.py |
| 搜索、导航与漫游 | src/core/places.js、src/nav/graph.js、src/modes/walk.js |
| 地图纠错与接收服务 | src/ui/feedback.js、src/ui/feedback.css、server/feedback.js、server/limits.js、server/index.js、vite.config.js |
| 图层与地图工具 | src/ui/mapTools.js |
| 楼名、别名、附翼归属、手工轮廓与取景 | tools/aerial_review.py、src/core/places.js |
| 篮球场围网、篮架底座的共享布局及碰撞 | src/core/courtLayout.js |
| 扫描线碰撞采样 | src/core/scanline.js、src/modes/walk.js |
| 阴影缓存与渲染器 | src/core/scene.js |
| 标签布局、搜索与详情卡 | src/ui/labels.js、src/ui/hud.js |
| 路线动画与资源释放 | src/nav/pathRenderer.js |

## 关键维护约定

- **发布 JSON 是生成产物。** 不要只修改 `public/data/campus.json`，下一次重建会覆盖它。可复现的修正应写入 `tools/aerial_review.py` 或 `tools/repair_data.py`。
- **不要用通用轮廓替换图书馆。** `main.js` 独立安装精修模型，通用建筑跳过 `isLib`。测试保留了原始模型哈希；确需修改时先备份、对照实景并审查测试基线。
- **附翼归属**　`structureId` 关联主楼，修改时同步检查标签、拾取和地点归属。`holes` 表示内庭院。
- **宿舍与临湖立面**　18 栋宿舍和公寓共用 `src/world/campusBlocks.js` 的立面逻辑。13 栋学生宿舍有天井，其中 9 处由 `tools/aerial_review.py` 的 `DORM_COURTS` 在既有外轮廓内估算。改天井后要重新生成数据，并确认屋面和点击区域都留空。B、C、D 栋及湖边组团与宿舍共用 `src/world/buildingParts.js` 的单面窗格，调整时注意内院法线方向。
- **架空层**　`groundPoly` 表示单块底层实体，`groundPolys` 表示被通道分开的多块实体，`groundOpen` 表示底层完全架空。立柱由 `groundColumns` 单独处理。A 座的 `upperWings` 分开生成两翼，中央从楼前到庭院仅保留立柱、两层连廊和顶部。底层两翼柱间可漫游，右侧保留楼梯间及学生服务大厅。调整后需检查中央各层视线、两侧柱间双向通行及 `a-arcade-walk` 自动导航。
- **显示道路不等于可导航道路。** 保留真实节点连接与桥、隧道、层级关系，不按平面交叉或距离强行补连；新增道路要明确是否接入 `graph`，并实际检查碰撞。
- **标签坐标和导航坐标分开。** `pos` 用于标签与详情，`nav` 是附近道路参考点；不要为标签好看而把导航终点移进建筑。
- **描图像素以原始影像为准。** 人工描图使用 3328 像素参考图及 `meta.referenceRaster.bounds`；发布影像已缩放为 2304 像素，其像素值不能直接用于原描图参数。
- **阴影按需刷新。** 新增会移动或改变可见性的投影物体时调用 `stage.invalidateShadows()`，避免残留旧阴影；现有图层开关已处理。

## 遗留问题与后续工作

| 问题 | 当前状态与接手建议 |
|---|---|
| 建筑位置与立面尚非实测复原 | 高度、柱距、楼梯、部分外观为近似；先找明确对应建筑和朝向的实拍，避免猜测全校平移。 |
| 建筑入口与导航落点有偏差 | 对照地点的 `nav`、建筑的 `entry` 和附近路网。优先补充经过实地确认的入口连接，保留碰撞保护。 |
| C—D 连廊未接入自动导航 | 可从柱间手动通过，仍需确认实际入口。下沉通道已可供跨区路线使用。 |
| 语心报告厅入口、部分 C/D 立面缺少充分核验 | 已有屋面及附翼模型；报告厅新找到的入口图未用于本轮修改，其中一图带“AI生成”标记，需其他实拍交叉核对。 |
| 八角楼精确位置待确认 | 当前为卫星屋面推断的仅查看参考点，不用于导航。 |
| 图书馆局部精度 | 主体轮廓已同步，悬挑屋檐、外阶和花池单独建模。背面开窗、设备和穹顶尺寸仍需要现场核实。 |
| 卫星影像时间、门禁及通行权限未知 | 不宣称反映最新校园现状或实时可通行情况。 |

本轮重点是道路与图书馆，尚未对全校其他建筑逐栋实地核验。

## 修改与交付前检查

- 前端修改：`npm test`、`npm run build`，在生产预览中检查相关交互。
- 数据修改：重建、审计、两套测试；对照卫星叠图，并实际检查相关地点归属、路径和碰撞。
- 发布检查：首页、地点搜索、一个起终点路线、漫游启停、卫星图层开关和手机窄屏。
- 最终构建后重新生成部署包；移交源码时附上本 README 与核验资料。

## 常见问题

| 现象 | 检查方式 |
|---|---|
| 改动后预览没变化 | 先 build 再刷新；确认访问的端口及服务目录。 |
| 页面停在加载、数据 404 | 使用 HTTP 服务，确认部署包含 `data/campus.json`，不能只上传 HTML 和 JS。 |
| WebGL 初始化失败 | 检查浏览器 WebGL 支持与硬件加速，查看页面错误提示。 |
| 卫星参考加载失败 | 检查 `data/reference.jpg` 是否完整，本地参考影像不依赖远程地图 API。 |
| 自动前往暂停 | 检查道路与建筑、水面、围栏的冲突，可手动绕行，不一定是寻路失败。 |
| Python 中文路径或输出异常 | 使用上述 `PYTHONUTF8` 与 `-X utf8`；字体报错按审计字体说明处理。 |

## 核验资料索引

| 资料 | 用途 |
|---|---|
| [收尾验证](docs/verification/final-polish.md) | 当前性能优化、浏览器验收与交付范围 |
| [数据审计](docs/verification/data-audit.json) | 当前生成数据的机器审核结果 |
| [卫星叠图](docs/verification/satellite-overlay.jpg) | 轮廓、庭院、校道与地标位置对照 |
| [航拍与道路核验](docs/verification/aerial-review.md) | 道路、屋面、下沉广场与篮球场依据 |
| [楼名与实景核验](docs/verification/photo-naming.md) | 命名、别名、归属和立面参考 |
| [主要建筑模型核验](docs/verification/main-buildings.md) | 主要建筑细化依据 |
| [地标照片与模型核验](docs/verification/landmark-detail.md) | 钟楼、教学楼、广场及看台 |
| [早期修复报告](docs/verification/repair-report.md) | 2026-12-09 的历史诊断与验证；其中数量和测试数不代表最终版本 |

后续以当前生成数据及最新核验记录为准，避免把早期报告的统计当成最终状态。`.backups/final-polish/` 保存性能对照与部分收尾前源文件，未包含在静态部署包内。
