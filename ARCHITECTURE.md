# A股日内盯盘 — 系统架构文档

> 版本 1.0 | 2026-06-23

---

## 1. 系统概览

纯前端单页应用（SPA），运行在浏览器中，无需后端服务器。实时监控 A 股自选股行情，提供 K 线图（日K/分时）、技术指标信号检测、板块异动追踪等功能。

| 维度 | 说明 |
|------|------|
| 架构 | 单体 SPA（index.html，~2000 行） |
| 运行环境 | 浏览器（Chrome/Edge 推荐） |
| 依赖 | ECharts 5.5.0（CDN） |
| 存储 | localStorage（自选股列表 + 信号历史） |
| 通信 | JSONP（跨域数据拉取） |

---

## 2. 组件架构

```
┌─────────────────────────────────────────────────────┐
│                     index.html                       │
├─────────────────────────────────────────────────────┤
│  ┌──────────┐  ┌──────────┐  ┌───────────────────┐  │
│  │ Top Bar  │  │  Chart   │  │   Sector Panel    │  │
│  │ (指数+   │  │  Panel   │  │   (涨幅/资金榜)   │  │
│  │  情绪)   │  │ (日K/分时)│  │      → 下钻      │  │
│  └──────────┘  └──────────┘  └───────────────────┘  │
│  ┌──────────┐                   ┌──────────────┐    │
│  │ Watchlist│                   │ Signal Log   │    │
│  │  Panel   │                   │ (可清空)     │    │
│  │(左侧栏)  │                   │ (底部栏)     │    │
│  └──────────┘                   └──────────────┘    │
│  ┌──────────────────────────────────────────────┐    │
│  │              Sector Modal (板块下钻)          │    │
│  └──────────────────────────────────────────────┘    │
└─────────────────────────────────────────────────────┘
```

### 面板说明

| 面板 | 位置 | 功能 |
|------|------|------|
| **Top Bar** | 顶部 | 上证/深证/创业板/沪深300 实时指数 + 市场情绪徽章 |
| **Watchlist Panel** | 左侧 | 自选股管理（添加/删除/选择），实时行情闪动 |
| **Chart Panel** | 中央 | ECharts 图表：日K（蜡烛图+MA+MACD+成交量）或分时图（价格线+均价+昨收参考线） |
| **Sector Panel** | 右侧 | 板块涨幅榜/资金榜 Top 15，点击弹出成分股下钻 |
| **Signal Log** | 底部 | 信号日志（可折叠/清空），每 3 分钟扫描一次 |
| **Sector Modal** | 浮层 | 板块成分股详情（代码/名称/涨跌幅/板块类别） |

---

## 3. 数据源

### 3.1 行情与指数 — 腾讯证券 API

| 接口 | URL | 用途 | 刷新 |
|------|-----|------|------|
| 指数行情 | `http://qt.gtimg.cn/q=s_sh000001,s_sz399001,s_sz399006,s_sh000300` | 四大指数实时数据 | 3s |
| 个股行情 | `http://qt.gtimg.cn/q=sz000001,sh600519,...` | 自选股实时报价（价格/涨跌幅/换手/量比/市盈率/市值/成交额） | 3s |

**返回格式**: `var v_xxx = "字段1~字段2~..."` (JSONP)

**关键字段**:
| 索引 | 字段 | 说明 |
|------|------|------|
| 1 | 名称 | 股票简称 |
| 3 | 现价 | 最新成交价 |
| 4 | 昨收 | 昨日收盘价 |
| 5 | 开盘价 | 今日开盘价 |
| 30 | 时间 | 行情更新时间 |
| 31 | 涨跌额 | 较昨收涨跌额 |
| 32 | 涨跌幅(%) | 涨跌百分比 |
| 33 | 最高价 | 日内最高 |
| 34 | 最低价 | 日内最低 |
| 38 | 换手率(%) | 日换手率 |
| 41 | 量比 | 当前成交量 / 5日均量 |
| 45 | 市盈率 | 动态PE |
| 50 | 量比 | 重复字段 |
| 51 | 涨停价 | 涨停板价格 |
| 52 | 跌停价 | 跌停板价格 |

### 3.2 K线数据 — 东方财富 Push2 API

| 接口 | URL | 用途 |
|------|-----|------|
| 日K线 | `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid={market}.{code}&klt=101&lmt=120` | 日K（120根，用于指标计算和信号检测） |
| 分时线 | `https://push2his.eastmoney.com/api/qt/stock/kline/get?secid={market}.{code}&klt=1&lmt=242` | 1分钟分时线（242根，覆盖全天） |

**参数说明**:
| 参数 | 说明 |
|------|------|
| `secid` | `0.{code}` = 深市, `1.{code}` = 沪市 |
| `klt` | `101` = 日线, `1` = 1分钟线 |
| `lmt` | 返回条数上限 |
| `fqt` | 复权方式: `0` = 不复权 |
| `fields2` | `f51~f61`: 时间/开/收/高/低/量/额/振幅/涨跌幅/涨跌额/换手率 |

**返回格式**: JSONP → `data.data.klines` = 字符串数组，每项格式为 `"日期,开,收,高,低,量,额,振幅,涨跌幅,涨跌额,换手率"`

### 3.3 板块行情 — 东方财富 Clist API

| 接口 | URL | 用途 | 刷新 |
|------|-----|------|------|
| 板块排名 | `https://push2.eastmoney.com/api/qt/clist/get?fs=m:90+t:2&fid=f3&pz=15` | 概念板块涨幅/资金 Top 15 | 10s |
| 板块成分股 | `https://push2.eastmoney.com/api/qt/clist/get?fs=b:{sectorCode}+f:!50&fid=f3&pz=50` | 板块下钻：该板块涨幅前 50 只个股 | 按需 |

**参数说明**:
| 参数 | 说明 |
|------|------|
| `fs=m:90+t:2` | 概念板块过滤 |
| `fid=f3` | 按涨跌幅排序 |
| `pz=15/50` | 每页条数 |
| `fields` | `f2`=现价, `f3`=涨跌幅, `f12`=代码, `f14`=名称, `f62`=主力净流入, `f66`=总市值 |

### 3.4 外部依赖

| 依赖 | 来源 | 用途 |
|------|------|------|
| ECharts 5.5.0 | `cdn.jsdelivr.net` | 图表渲染（K 线/分时/成交量/MACD） |

---

## 4. 信号检测引擎

### 4.1 架构

```
┌──────────────────────┐     ┌─────────────────────┐
│  startPolling()      │────▶│  每 180s 扫描        │
│  signalTimer         │     │  checkAllSignals()   │
└──────────────────────┘     └──────┬──────────────┘
                                    │
                          ┌─────────▼──────────┐
                          │  for each 自选股    │
                          │  checkSingleStock() │
                          └─────────┬──────────┘
                                    │
                    ┌───────────────▼───────────────┐
                    │  fetchKLine → 日K 120 根       │
                    │  computeDailyIndicators()      │
                    │  → MA5/10/20, MACD, RSI(6)    │
                    └───────────────┬───────────────┘
                                    │
                    ┌───────────────▼───────────────┐
                    │  detectSignals()              │
                    │  8 类独立触发                 │
                    │  + 分层去重                   │
                    └───────────────────────────────┘
```

### 4.2 信号类别

| # | 信号类型 | 数据源 | 去重策略 | 方向 |
|---|---------|--------|---------|------|
| 1 | MA5/MA10 金叉/死叉 | 日K收盘价 | 每日一次 | 买入/卖出 |
| 2 | MACD DIF/DEA 交叉 | EMA12/26 差值 | 每日一次 | 买入/卖出 |
| 3 | RSI(6) 超买超卖 | 6日RSI | 每日一次 | 深度(25/75)/轻度(35/65) |
| 4 | 放量突破 | 5日均量 × 1.5 | 每日一次 | 上涨/下跌/异常 |
| 5 | 价格 vs MA20 | 收盘价 / MA20 | 每日一次 | 突破/跌破 |
| 6 | 均线排列转变 | MA5/10/20 排序 | 每日一次 | 多头/空头 |
| 7 | 情绪共振 | 大盘情绪 + 个股涨跌 | 30分钟 | 买入/卖出 |
| 8 | 日内极端波动 | 实时涨跌幅 > 3%/5% | 30分钟 | 买入/卖出 |

### 4.3 去重机制

| 层级 | 策略 | 适用 |
|------|------|------|
| `dailySignalCache` | `{date: {code: [reason1, reason2]}}` | 日K信号（类型1-6），每天每种信号只发一次 |
| `lastSignalTimes` | `{dedupKey: timestamp}`，30分钟窗口 | 日内信号（类型7-8），同类型信号30分钟内不重复 |

### 4.4 市场情绪计算

基于四大指数涨跌情况：
- ≥ 75% 指数上涨 → `bullish`（大盘偏强）
- ≥ 75% 指数下跌 → `bearish`（大盘偏弱）
- 其他 → `neutral`

---

## 5. 状态管理

所有状态存储在 `App` 对象中（全局单例），无外部状态管理库。

| 字段 | 类型 | 说明 |
|------|------|------|
| `watchlist` | Array | 自选股列表 `[{code, name, market}]` |
| `activeStock` | String | 当前选中股票代码 |
| `quotes` | Object | 实时行情缓存 `{code: {...}}` |
| `klineData` | Array | 当前 K 线数据 |
| `klineDaily` | Object | 日K缓存 `{code: klines}` |
| `chartType` | String | `'daily'` / `'intraday'` |
| `chartInstance` | Object | ECharts 实例引用 |
| `signalHistory` | Array | 信号历史（上限 200 条） |
| `dailySignalCache` | Object | 日级信号去重 `{date: {code: [reasons]}}` |
| `lastSignalTimes` | Object | 日内信号时间去重 `{key: timestamp}` |
| `marketSentiment` | String | `'bullish'` / `'bearish'` / `'neutral'` |
| `indexChanges` | Object | 四大指数涨跌幅 |
| `sectorRanks` | Object | 板块排名缓存 `{name: {rank, pct, flow, code}}` |
| `sectorTab` | String | `'pct'` / `'flow'` |

### localStorage 持久化

| Key | 内容 |
|-----|------|
| `watchlist` | 自选股列表 JSON |
| `signal_history` | 最近 200 条信号记录 JSON |

---

## 6. 轮询时序

```
启动时:
  ├─ 即刻: fetchIndexData() + fetchSectorData() + fetchStockQuotes()
  └─ 2s 后: checkAllSignals() (首次信号扫描)

运行时:
  ├─ 每 3s:   fetchStockQuotes() + fetchIndexData()
  ├─ 每 10s:  fetchSectorData()
  └─ 每 180s: checkAllSignals()
```

---

## 7. 数据流

```
             ┌──────────────┐
             │  用户操作     │
             └──────┬───────┘
                    │
    ┌───────────────┼───────────────┐
    │               │               │
    ▼               ▼               ▼
┌──────┐     ┌──────────┐    ┌──────────┐
│ 添加  │     │ 选择股票  │    │ 切换面板  │
│ 自选  │     │selectStock│    │ tab/板块  │
└──┬───┘     └────┬─────┘    └────┬─────┘
   │              │               │
   ▼              ▼               ▼
fetchQuotes   loadChart()    fetchSectorData
   │              │          renderSectors
   ▼              ▼               │
parseQuotes   fetchKLine()        ▼
   │              │          openSectorModal
   ▼              ▼               │
renderWatchlist renderChart()     ▼
                buildOption   fetchSectorStocks
                    │               │
                    ▼               ▼
              detectSignals   renderSectorStocks
                    │
                    ▼
              notifySignal
              renderSignalLog
```

---

## 8. 关键设计决策

| 决策 | 理由 |
|------|------|
| 纯前端 SPA | 无需后端部署，零服务器成本 |
| JSONP 跨域 | 东方财富/腾讯 API 仅支持 JSONP，不支持 CORS |
| ECharts 实例复用 | 避免频繁销毁/创建 DOM 开销 |
| 日K信号每日一次 | 日K收盘价盘中不变，重复触发无意义 |
| 日内信号 30 分钟去重 | 避免价格在阈值附近震荡造成信号风暴 |
| 信号只扫描不拦截 | 不因信号改变用户操作，仅作为信息辅助 |

---

## 9. 浏览器兼容性

| 特性要求 | 说明 |
|----------|------|
| ES6+ | 箭头函数、模板字符串、async/await、解构 |
| Web Audio API | 信号提示音（AudioContext） |
| Notification API | 桌面通知（需用户授权） |
| localStorage | 数据持久化 |
| ECharts 5.x | 图表渲染 |
