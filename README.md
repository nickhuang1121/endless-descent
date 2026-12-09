# Endless Descent 無限地城

以第三人稱操作黑暗地城中的中世紀騎士。玩家沿路徑前進或後退，攝影機會自動轉向。走到出口樓梯中段時，遊戲會將玩家移到下一層樓梯的對應位置。

## 戰鬥原型與試招

在遊戲左上「操作／試招」選「設置練習靶」，三個打點會立在騎士前方。橫滑能決定劍路，續攻時機和站位會改變能碰到哪些靶。可以就地重設、收起靶架，或繼續原本的地城探索。

[逐系列動畫研究](docs/combat-research.md) · [可搜尋的 234 段動畫分解圖](docs/combat/animation-atlas.html) · [逐段量測表](docs/combat/attack-measurements.csv)

## 啟動與操作

在專案根目錄啟動靜態伺服器，再以支援 WebGL 2 的瀏覽器開啟 `http://localhost:3000/`。

```sh
python3 -m http.server 3000
```

| 操作 | 手機（直向與橫向） | 桌面 |
| --- | --- | --- |
| 前進／倒退 | 在遊戲畫面向上／下拖曳並按住 | W／S 或 ↑／↓ |
| 向前跑 | 上滑超過有效行程的 60%，同一根手指拉回 60% 內恢復走路 | 280 毫秒內連按兩次 W，按住第二次跑步，放開停止 |
| 攻擊／連擊 | 輕點攻擊，每段快收招時再點一下，最多三段 | 滑鼠左鍵攻擊，每段快收招時再按一下，最多三段 |
| 防禦 | 原地長按，放開解除 | 按住／放開滑鼠右鍵 |
| 後翻滾 | 快速向下滑 | 空白鍵 |
| 左斜斬／右斜斬 | 明確向左／右橫滑約 44 px | A／D |
| 跑步突進斬 | 跑動後鬆手，0.32 秒內輕點 | 跑動中或剛鬆開 W 時按左鍵 |
| 騰空落斬 | 原地長按進入防禦，再向上滑 | E |
| 架劍還擊 | 原地長按進入防禦，再向任一側橫滑 | F，或按住右鍵再按左鍵 |
| 起身掃斬 | 後滾最後 35% 或結束後 0.22 秒內輕點 | 在相同時間按左鍵 |

正面三連擊沿用 Attack1，前兩段的銜接窗口也可橫滑轉入斜斬。左斜斬用 Attack9 踏前 0.48 公尺，可續攻一次。右斜斬用 Attack5 在原地出手，可續攻兩次，首斬在 0.55 秒可轉回防禦，左斜斬需等到 0.80 秒。橫滑出劍後在金色區段內輕點即可續招。停手會播放該段原有的收招。

突進斬前進 2.15 公尺，跳劈前進 1.05 公尺，後滾追擊只從起身的劍路重新推進 0.55 公尺。這些是地城路徑上的設計距離。後滾本身維持原來的位移曲線。

**練習方式**

1. 原地設靶後輕點，比較正面斬和兩種橫滑各自掃過哪些靶。靶面亮起和命中提示取決於劍刃真正經過的位置。改變劍長也會改變可及範圍。
2. 回到平坦走道，重設靶架，後退到顯示約 2.5 公尺，再試跳劈或突進斬。回到近距離重做可觀察衝過目標的情形。
3. 在靶前等待中央靶蓄光。每三秒一次來擊，持續防禦可擋下。在來擊前讓架劍起手對準脈衝，可取得 0.55 秒的截擊機會，輕點便從已架好的姿勢還擊。失去時機會完成較慢的普通架劍還擊。

角色倒退和後翻滾時持續面朝路徑正向。

遊戲左上的「動畫／劍長」面板可搜尋並切換 V3 的 471 段片段，按 IP 和 RM 分組。RM 片段保留姿勢、轉身和垂直動作，預覽時固定平面位置。選「正常遊玩」或收起面板即可恢復操作。劍刃長度可即時調整，劍柄維持固定尺寸，選擇會保存在目前的瀏覽器。

Three.js 隨專案放在 `vendor/`。GitHub Pages 直接發布包含 `index.html`、`style.css`、`src/`、`assets/`、`vendor/` 和 `docs/combat/` 的目錄即可。資源使用相對路徑，支援專案子路徑。

### V3 動畫與 GitHub Pages

手機可直接開啟 [GitHub Pages 試玩版](https://nickhuang1121.github.io/endless-descent/)。開場先顯示地城與「騎士：重定向」的下載進度。按左上角的騎士按鈕可切換至「騎士：V3 原始」，第一次切換時才下載該角色。每位騎士的遊戲版模型包含自己的骨架和所有實戰動作。「動畫／劍長」可選 471 段預覽動作，選到額外片段時才下載對應的動作檔。可以在同一個樓層、同一個練習靶或同一段動畫預覽中比較兩套角色。

重定向版在轉接時會依騎士的大腿和小腿長度重算膝蓋彎曲，讓前腳掌跟隨原始 Mixamo FBX 的位置和旋轉。騎士的靴尖綁在腳趾骨上。遊戲播放待機、走跑和防禦時會取樣靴底，在樓梯上分別對齊左右腳踩到的踏面。

原始 FBX 與轉接用的中間檔留在本機，發布檔把動作嵌入遊戲角色。[動畫來源](https://gamedev-hero.itch.io/two-handed-sword-animation-v3) · [Game Dev Hero 授權](https://itch.io/blog/1578239/animation-asset-license)

若更新骨架或動畫來源，以 Blender 4.2 以上從 Mixamo 檔案重建網頁使用的動作檔。macOS 指令如下。

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python-exit-code 1 --python scripts/retarget-sword-v3.py -- \
  '素材庫_不要同步git/TwoHandedSwordAnimationV3_Mixamo' assets/knight.glb \
  assets/animations/v3/gameplay.json --library assets/animations/v3/library
python3 scripts/pack-knight-motion.py assets/knight.glb assets/animations/v3
```

更新任一完整模型（`assets/knight.glb` 或 `assets/knight-v3.glb`）後，使用已安裝 Pillow 的 Python 執行 `python3 scripts/build-play-assets.py`，並一併發布產生的 `assets/play/`。支援 gzip 解壓縮的瀏覽器優先下載壓縮模型，其餘瀏覽器直接載入同一份精簡 GLB。

左手握柄的位置與放手時機取自原版 Unreal 示範，已隨各段網頁動畫匯出。若原版動畫包更新，可先以 .NET 9 重新擷取接觸資料，再執行上方的 Blender 指令。

```sh
dotnet run --project scripts/ue-support-grip -- \
  /path/to/TwoHandSwordAnimV3 scripts/v3-support-grip.json
```

## 模組職責

| 模組 | 職責 |
| --- | --- |
| `src/main.js` | 瀏覽器入口。組裝輸入、模擬與呈現，限制每幀的時間步長。 |
| `src/config.js` | 集中管理地城尺寸、移動、樓層切換、相機、觸控、小地圖與顯示參數。著色器與程序材質的美術參數由各自的渲染模組維護。 |
| `src/game/game.js` | 建立及持有玩家狀態，協調攻擊分段、防禦、翻滾、移動與樓層進度。 |
| `src/game/movement.js` | 依輸入軸與經過秒數更新速度、路徑位置和步行距離。 |
| `src/game/floor.js` | 判斷樓梯區間，處理樓層遞增和樓梯位置換算。 |
| `src/game/path.js` | 定義 8 字型路徑、高度、交叉點及樓層位移，提供座標及正向切線查詢。 |
| `src/input.js`、`gesture.js` | 鍵盤滑鼠與全螢幕觸控轉接層，輸出共用的移動軸、防禦狀態及攻擊／翻滾指令。 |
| `src/action-config.js`、`src/game/roll.js` | 管理連擊銜接時機、翻滾距離與根位移取樣曲線。 |
| `src/view/character.js` | 載入騎士 GLB，依遊戲狀態或面板選擇播放 V3 動畫。 |
| `src/view/camera-collision.js` | 供第三人稱跟隨鏡頭查詢地城遮擋。 |
| `src/view/world.js`、`camera.js` | 前者管理 WebGL、場景、尺寸及繪圖迴圈，後者計算第三人稱跟隨鏡頭和自動轉向。 |
| `src/view/dungeon.js`、`materials.js`、`textures.js`、`three.js` | 建立地城網格、火把、光照和程序材質，並透過同一入口載入內附的 Three.js。 |
| `src/ui/hud.js`、`minimap.js` | 更新樓層、提示與載入狀態，並用 Canvas 2D 繪製路線與玩家位置。 |

每幀由輸入模組提供移動軸，`game.update(command, dt)` 更新玩家狀態，HUD、相機與小地圖再讀取狀態並繪圖。`src/game/` 只依賴純 JavaScript，可在瀏覽器以外執行。玩家狀態包含樓層 `floor`、樓層內的路徑距離 `u`、速度 `speed` 與累計步行距離 `stride`。樓梯切換會保留越過門檻的距離和步行節奏。

## V3 遊戲動畫

| 角色狀態 | V3 片段的來源與用途 |
| --- | --- |
| Idle | `Idle1_IP`，循環待機 |
| WalkForward／WalkBackward | `Walk_Fw_Loopable_IP`／`Walk_Bw_Loopable_IP`，依原始根位移校正循環的幀時間，再按遊戲移動速度調整步頻 |
| RunForward | `Run_Fw_Loopable_IP`，依跑速調整步頻，走跑切換時對齊著地腳 |
| Attack | `Attack1_Stage1_IP` 與同段收招 |
| Combo | `Attack1_Stage2_IP` 與同段收招 |
| Finisher | `Attack1_Stage3_IP` |
| Guard | `Defense_Start_IP` 接上循環的 `Defense_Idle_IP` |
| RollBackward | `Roll_Bw_RM`。後退距離由核心依 V3 曲線更新 `u`，最多 4.67 公尺，到入口為止 |

中世紀騎士網格綁定到遊戲現有的 65 骨骨架，雙手手甲會跟隨十指彎曲。`assets/knight.glb` 包含網格、骨架、右手武器掛點與 V3 遊戲動作資料。

試玩用的佔位劍對齊原版示範角色右手的 `Weapon` 掛點。劍尖與護手方向取自 `SM_Sword`，左手依每格握點做雙節手臂 IK，原動畫放手時解除修正。第三人稱鏡頭以地城實際幾何查詢遮擋，靠近石柱及樓梯會縮短鏡距，離開後平滑拉遠。

舊版武士的驗收圖涵蓋棚拍、原版對照、動作及遊戲內視角。[六角度棚拍](docs/art/samurai-studio.jpg) · [P1 與 P1.1 對照](docs/art/samurai-comparison.jpg) · [動作取樣](docs/art/samurai-motion.jpg) · [地城實機畫面](docs/art/samurai-gameplay.jpg)

試招模式會針對固定靶進行劍身掃掠與防禦時機判定。敵人、角色數值及對敵傷害屬於後續階段。開發時以 `window.__descent` 查看路徑距離、樓層、角色狀態與相機。

## 後續擴充

- **戰鬥、耐力、武器精通度與鋒利度**可依各自規則加入 `src/game/`，由遊戲更新函式協調狀態。鍵盤與觸控手勢可在輸入層轉為遊戲動作，HUD 讀取對應狀態顯示。
- **敵人生成與戰利品**可用樓層與路徑距離定義位置。核心負責生成、掉落及拾取，渲染層再把位置轉成場景座標。8 字交叉點的兩段路徑有不同的 `u`，可據此區分行進進度。
- **營地與傳送點**可儲存 `{ floor, u }` 作為位置，並由樓層模組處理狀態切換。新增跳轉流程時，應一併定義速度、步行距離及相機平滑狀態如何處理。

## 回歸測試

使用 Node.js 22.7 以上版本執行核心、操作與攝影機回歸測試。

```sh
node --test tests/*.test.mjs
```

瀏覽器驗收可在樓梯、轉角與石柱旁測試鏡頭遮擋，再測試收招前的節奏連擊、持續防禦、倒退及後翻滾。手機可比對慢速下拖與快速下滑的辨識，以及旋轉螢幕後的控制區與構圖。

本階段已在 Chromium 以軟體 WebGL 測試桌面與模擬觸控。實體手機的幀率、手勢手感與瀏覽器安全區仍需實機驗收。
