# Endless Descent 無限地城

以第三人稱操作黑暗地城中的中世紀騎士。玩家沿路徑前進或後退，攝影機會自動轉向。走到出口樓梯中段時，遊戲會將玩家移到下一層樓梯的對應位置。

## 啟動與操作

在專案根目錄啟動靜態伺服器，再以支援 WebGL 2 的瀏覽器開啟 `http://localhost:3000/`。

```sh
python3 -m http.server 3000
```

| 操作 | 手機（直向與橫向） | 桌面 |
| --- | --- | --- |
| 前進／倒退 | 在遊戲畫面向上／下拖曳並按住 | W／S 或 ↑／↓ |
| 攻擊／連擊 | 輕點攻擊，每段快收招時再點一下，最多三段 | 滑鼠左鍵攻擊，每段快收招時再按一下，最多三段 |
| 防禦 | 原地長按，放開解除 | 按住／放開滑鼠右鍵 |
| 後翻滾 | 快速向下滑 | 空白鍵 |

角色倒退和後翻滾時持續面朝路徑正向。

Three.js 隨專案放在 `vendor/`。GitHub Pages 直接發布包含 `index.html`、`style.css`、`src/`、`assets/` 和 `vendor/` 的目錄即可。資源使用相對路徑，支援專案子路徑。

### 在 GitHub Pages 測試 V3 動畫

在 [遊戲頁](https://nickhuang1121.github.io/endless-descent/) 按「載入 V3 動畫」，選擇本機 `素材庫_不要同步git/knight-v3-motion.json`。顯示「V3 · Attack1 已載入」後，待機、前進與倒退、防禦、後翻滾和三段攻擊會切到 V3。出現「可接第 2 段」或「可接第 3 段」時再按一次攻擊。沒有接招時會播放該段的收招。

瀏覽器直接讀取所選檔案。原始 FBX 與轉接後的 JSON 都留在 Git 忽略的素材庫內。重新整理後可再選一次檔案。動畫來源為 [Game Dev Hero 的 Two Handed Sword Animation V3](https://gamedev-hero.itch.io/two-handed-sword-animation-v3)。

使用 Blender 4.2 以上從已購買並解壓的 Mixamo 檔案重建本機動作檔。macOS 指令如下。

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup \
  --python-exit-code 1 --python scripts/retarget-sword-v3.py -- \
  '素材庫_不要同步git/TwoHandedSwordAnimationV3_Mixamo' assets/knight.glb \
  '素材庫_不要同步git/knight-v3-motion.json'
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
| `src/view/character.js` | 載入騎士 GLB，依角色狀態播放或混合預設或本機 V3 動畫。 |
| `src/view/camera-collision.js` | 供第三人稱跟隨鏡頭查詢地城遮擋。 |
| `src/view/world.js`、`camera.js` | 前者管理 WebGL、場景、尺寸及繪圖迴圈，後者計算第三人稱跟隨鏡頭和自動轉向。 |
| `src/view/dungeon.js`、`materials.js`、`textures.js`、`three.js` | 建立地城網格、火把、光照和程序材質，並透過同一入口載入內附的 Three.js。 |
| `src/ui/hud.js`、`minimap.js` | 更新樓層、提示與載入狀態，並用 Canvas 2D 繪製路線與玩家位置。 |

每幀由輸入模組提供移動軸，`game.update(command, dt)` 更新玩家狀態，HUD、相機與小地圖再讀取狀態並繪圖。`src/game/` 只依賴純 JavaScript，可在瀏覽器以外執行。玩家狀態包含樓層 `floor`、樓層內的路徑距離 `u`、速度 `speed` 與累計步行距離 `stride`。樓梯切換會保留越過門檻的距離和步行節奏。

## 預設騎士動畫

| 角色狀態 | GLB 片段的來源與用途 |
| --- | --- |
| Idle | `Idle_IP`，循環待機 |
| WalkForward／WalkBackward | `Walk_Fw_IP`／`Walk_Bw_IP`，依路徑移動速度調整步頻 |
| Attack | `AttackCombo2_Stage1_Complete_IP`，單次播放，接近收招時可輸入第二段 |
| Combo | `AttackCombo2_Stage2_Complete_IP`，從第一段銜接，接近收招時可輸入第三段 |
| Finisher | `AttackCombo1_Stage1_Complete_IP`，第三段專用攻擊，約 1.53 秒 |
| Guard | 從 `Deflect_IP` 擷取持刀姿勢，按住期間維持 |
| RollBackward | `Roll_Bw_RM`，1.2 秒。後退距離由核心依曲線更新 `u`，最多 4.67 公尺，到入口為止 |

中世紀騎士的模型與貼圖來自提供的 GLB。騎士網格綁定到遊戲的 65 骨骨架，八段動畫和右手武器收錄於 `assets/knight.glb`。 騎士腿部沿用原始網格的輪廓，骨盆以下的腿骨關節對齊原始盔甲。靴面、護脛與護膝的硬質區域由對應骨骼帶動，混合權重集中在踝部和膝部的接合處。

刀固定在右手掛點，雙手靠近握柄時會微調刀的朝向。第三人稱鏡頭以地城實際幾何查詢遮擋，靠近石柱及樓梯會縮短鏡距，離開後平滑拉遠。

舊版武士的驗收圖涵蓋棚拍、原版對照、動作及遊戲內視角。[六角度棚拍](docs/art/samurai-studio.jpg) · [P1 與 P1.1 對照](docs/art/samurai-comparison.jpg) · [動作取樣](docs/art/samurai-motion.jpg) · [地城實機畫面](docs/art/samurai-gameplay.jpg)

地城中只有玩家動作與動畫表現。攻擊判定、角色數值及敵人屬於後續階段。開發時以 `window.__descent` 查看路徑距離、樓層、角色狀態與相機。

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
