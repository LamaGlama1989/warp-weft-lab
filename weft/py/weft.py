"""
Weft Lab でつないだ縦持ちデータを、pandas の DataFrame に読み込む小さなモジュール。

Weft Lab のノートブック（JupyterLite）では、そのまま使える::

    import weft
    df = weft.load()        # つないだ縦持ちの表（値は元の文字のまま）
    weft.datasets()         # データセットの一覧
    w = weft.wide(df)       # 項目ごとの列に広げた表（型の列に従って型を変える）

アプリの外の Python（Anaconda など）でも、Weft Lab の「Python 用に書き出す」で出した
weft_data.json と weft.py を同じフォルダに置けば、同じように使える（weft.load("weft_data.json")）。

依存は pandas だけ（日本語のグラフのために、matplotlib があればフォントを設定する）。
決まり（VISION.md の「解析用の Python モジュール」）：
  - NA（値がない）は None、未入力は "" で、縦持ちの表の中でそのまま見分けられる。
  - 未入力の行は既定で外す（include_blank=True で残す）。
  - 決まった列の名前は 行番号・項目・値・単位・型 と データセット だけ。
"""
import json
import os
import warnings

import pandas as pd

__all__ = ["load", "datasets", "wide", "DATASET", "ROWNO", "ITEM", "VALUE", "UNIT", "TYPE"]

FORMAT = "weft-lab-data"
VERSION = 1
DATA_FILE = "weft_data.json"

# 決まった列の名前（Warp Lab の縦持ちデータと、Weft Lab がつなぐときに足す「データセット」）
DATASET = "データセット"
ROWNO = "行番号"
ITEM = "項目"
VALUE = "値"
UNIT = "単位"
TYPE = "型"
_LONG = (ITEM, VALUE, UNIT, TYPE)

_last = None  # 直近に読み込んだ weft_data.json の中身（datasets() が使う）


def _find(path):
    if path:
        return path
    # ノートブックの場所から探し、なければ JupyterLite のファイルの一番上（/drive）を見る
    for p in (DATA_FILE, os.path.join("/drive", DATA_FILE)):
        if os.path.exists(p):
            return p
    raise FileNotFoundError(
        f"{DATA_FILE} が見つかりません。Weft Lab のノートブックの画面で開いているか、"
        f"アプリの外なら weft.load(\"{DATA_FILE}\") のようにファイルの場所を渡してください")


def _read(path=None):
    global _last
    with open(_find(path), encoding="utf-8") as f:
        d = json.load(f)
    if not isinstance(d, dict) or d.get("format") != FORMAT:
        raise ValueError("Weft Lab から書き出したデータ（weft_data.json）ではありません")
    if d.get("version") != VERSION:
        raise ValueError(f"この weft.py では読めない版のデータです（版 {d.get('version')}）。weft.py も書き出し直してください")
    _last = d
    return d


def load(path=None, include_blank=False, quiet=False):
    """つないだ縦持ちの表を DataFrame で返す。

    path          weft_data.json の場所。省くと、ノートブックの場所（JupyterLite ではファイルの一番上も）から探す。
    include_blank True なら未入力（値が ""）の行も残す。既定では外す（入力途中の印で、解析には要らない）。
    quiet         True なら、読み込んだときの要約を出さない。

    値の列は元の文字のまま（数値も文字）。数値として使うときは wide() で広げるか、pd.to_numeric で直す。
    「データセット」の列は「表題 | ファイル名 | id の先頭8文字」で、category（データセットの順）。
    """
    d = _read(path)
    cols = [c["name"] for c in d["columns"]]
    df = pd.DataFrame(d["rows"], columns=cols, dtype=object)
    blank = 0
    if VALUE in df.columns and not include_blank:
        keep = df[VALUE].map(lambda v: v != "")
        blank = int((~keep).sum())
        df = df[keep].reset_index(drop=True)
    if ROWNO in df.columns:
        df[ROWNO] = pd.array(df[ROWNO], dtype="Int64")
    if DATASET in df.columns:
        df[DATASET] = pd.Categorical(df[DATASET], categories=[x["label"] for x in d.get("datasets", [])])
    if not quiet:
        when = str(d.get("exportedAt", ""))[:16].replace("T", " ")
        title = f"「{d['title']}」" if d.get("title") else ""
        note = f"（未入力の {blank:,} 行は外しました。include_blank=True で残せます）" if blank else ""
        print(f"Weft のデータ{title}：{len(d.get('datasets', []))} データセット・{len(df):,} 行{note}　書き出し {when}")
    return df


def datasets(path=None):
    """データセットの一覧（データセット・表題・ファイル名・id・行数・列）。

    「列」は、そのデータセットが持っている分類の列（そろえたあとの名前）。ここにない列は、そのデータセットでは NA になっている。
    load() のあとなら同じデータを使う。path を渡すと読み直す。
    """
    d = _read(path) if (path or _last is None) else _last
    rows = [{DATASET: x["label"], "表題": x.get("title", ""), "ファイル名": x.get("fileName", ""), "id": x["id"],
             "行数": x.get("rows", 0), "列": list(x.get("columns", []))} for x in d.get("datasets", [])]
    return pd.DataFrame(rows, columns=[DATASET, "表題", "ファイル名", "id", "行数", "列"])


def _follow():
    """列の名前 → 付いている先の列の名前（直近に読み込んだ weft_data.json で of を持つ列。外部の DB の ID と、そこから付けた列）"""
    return {c["name"]: c["of"] for c in (_last or {}).get("columns", []) if c.get("of")}


def _label(item, unit):
    return f"{item} ({unit})" if unit else str(item)


def _blankish(v):
    return v is None or v == "" or (isinstance(v, float) and v != v)


def _convert(values, types, name):
    """型の列に従って列の型を変える。型が混ざっていたら文字のまま残して警告する"""
    kinds = sorted({t for t in types if t})
    s = pd.Series(values, dtype=object)
    if len(kinds) > 1:
        warnings.warn(f"列「{name}」に型が混ざっています（{'・'.join(kinds)}）。文字のまま残します", stacklevel=3)
        return s
    kind = kinds[0] if kinds else ""
    if kind == "数値":
        return pd.to_numeric(s.map(lambda v: None if _blankish(v) else v), errors="coerce").astype("float64")
    if kind == "選択肢":
        cats = list(dict.fromkeys(v for v in s if not _blankish(v)))  # 出てきた順
        return pd.Series(pd.Categorical(s.map(lambda v: None if _blankish(v) else v), categories=cats))
    if kind in ("日付", "日時"):
        return pd.to_datetime(s.map(lambda v: None if _blankish(v) else v), errors="coerce")
    return s  # 文字列：元の文字のまま（NA は None、未入力は ""）


def wide(df, columns=None):
    """項目を列に広げる（1行が「データセット・行番号・分類の列」の組）。

    列名は「項目 (単位)」（単位がなければ項目名だけ）。単位が違えば別の列になる。
    columns  条件（調査日など）も横に広げたいときに、その列の名前（1つか、名前の並び）。
             列名は「項目 (単位) | 条件の値」になり、その条件の列は行の組から外れる（条件のない項目は名前のまま）。
    外部の DB の ID の列と、そこから付けた列（weft_data.json で of を持つ列）は、付いている先の列の値で決まる。
    付いている先が項目か、columns= で広げる条件なら、行の組に入れず、広げた表にも残さない。
    型の列に従って型を変える：数値→float64、文字列→文字（NA は None、未入力は ""）、選択肢→category（出てきた順）、
    日付・日時→datetime64。数値などに直すと、NA と未入力はどちらも NaN（NaT）になる。
    """
    missing = [c for c in _LONG if c not in df.columns]
    if missing:
        raise ValueError(f"縦持ちの表ではありません（{'・'.join(missing)} の列がありません）。weft.load() で読んだ表を渡してください")
    spread = [columns] if isinstance(columns, str) else list(columns or [])
    for c in spread:
        if c not in df.columns or c in _LONG or c in (DATASET, ROWNO):
            raise ValueError(f"「{c}」は横に広げられる列ではありません（分類の列の名前を渡してください）")
    follow = _follow()
    keys = [c for c in df.columns if c not in _LONG and c not in spread and follow.get(c) not in (ITEM, *spread)]

    def key_of(row):  # NaN（pandas が入れた NA）は None にそろえる。未入力の "" はそのまま
        return tuple(None if isinstance(row[c], float) and row[c] != row[c] else row[c] for c in keys)

    rows, cols = {}, {}   # 行の組 → 位置、列名 → [値の dict, 型の集合]
    seen = set()
    data = df[keys + spread + list(_LONG)].to_dict("records")
    for r in data:
        k = key_of(r)
        if k not in rows:
            rows[k] = len(rows)
        name = _label(r[ITEM], r[UNIT])
        if spread:
            name = " | ".join([name] + [str(r[c]) for c in spread if not _blankish(r[c])])  # 条件のない項目（行属性の値）は名前のまま
        if name not in cols:
            cols[name] = [{}, []]
        if (k, name) in seen:
            raise ValueError(f"同じ行の組に「{name}」が2つあります。条件の列を columns= で横に広げるか、絞り込んでから広げてください")
        seen.add((k, name))
        cols[name][0][rows[k]] = r[VALUE]
        cols[name][1].append(r[TYPE])
    clash = [n for n in cols if n in keys]
    if clash:
        raise ValueError(f"広げた列の名前が、分類の列の名前と重なります：{'・'.join(clash)}")
    out = pd.DataFrame(list(rows), columns=keys)
    for c in keys:
        if c == ROWNO:
            out[c] = pd.array(out[c], dtype="Int64")
        elif c == DATASET and isinstance(df[c].dtype, pd.CategoricalDtype):
            out[c] = pd.Categorical(out[c], categories=df[c].cat.categories)
    n = len(out)
    for name, (vals, types) in cols.items():
        out[name] = _convert([vals.get(i) for i in range(n)], types, name)  # どちらも 0 からの行の番号
    return out


def _setup_font():
    """matplotlib で日本語が出るようにする（同梱の Noto Sans JP、なければ PC にある日本語のフォント）"""
    try:
        from matplotlib import font_manager, rcParams
    except ImportError:
        return
    here = os.path.dirname(os.path.abspath(__file__))
    for p in (os.path.join(here, "fonts", "NotoSansJP-Regular.otf"),):
        if os.path.exists(p):
            try:
                font_manager.fontManager.addfont(p)
                rcParams["font.family"] = [font_manager.FontProperties(fname=p).get_name(), "sans-serif"]
                rcParams["axes.unicode_minus"] = False
                return
            except Exception:
                pass
    have = {f.name for f in font_manager.fontManager.ttflist}
    for name in ("Yu Gothic", "Meiryo", "Hiragino Sans", "Hiragino Kaku Gothic ProN", "Noto Sans CJK JP", "Noto Sans JP", "IPAexGothic"):
        if name in have:
            rcParams["font.family"] = [name, "sans-serif"]
            rcParams["axes.unicode_minus"] = False
            return


_setup_font()
