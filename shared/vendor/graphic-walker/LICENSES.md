# 同梱した部品（Graphic Walker）

グラフの画面（`shared/graph.js`）で使う Graphic Walker を、CDN（esm.sh）から読まずに、ここに置いて読む（API.md「5. セキュリティ」。外から読むものを減らし、版を固定するため）。

- 取得元：esm.sh（2026-11-30）。`@kanaries/graphic-walker@0.6.0?bundle&deps=react@19.3.1,react-dom@19.3.1,styled-components@6.6.0` と、それが読むファイル
- 中身は esm.sh が組み立てたもののまま。読み込む先（import）だけを、このフォルダの中のファイルに書き換えた
- 入れ替えるとき：同じ手順で取り直し、`graph.js` の `GW_URL` の版を合わせる。グラフを HTML で保存する機能（`gwExportHtml`）は、保存した HTML をアプリの外で開くので、今も esm.sh（`GW_EXPORT_URL`）から読む

| ファイル | 中身 | ライセンス |
|---|---|---|
| `graphic-walker.mjs` | Graphic Walker 0.6.0 と、それが使う部品（styled-components 6.6.0・vega・vega-lite・d3・leaflet・mobx・radix-ui・i18next など。一覧は Graphic Walker の package.json の dependencies） | Graphic Walker：Apache-2.0。部品はそれぞれのライセンス（MIT・BSD・ISC など） |
| `react-react.mjs` | React 19.3.1 | MIT（下） |
| `react-dom-*.mjs` | React DOM 19.3.1（client・server） | MIT（下） |
| `scheduler*.mjs` | scheduler 0.28.0 | MIT（下） |

**公開用のリポジトリに写す前に**：Graphic Walker に含まれる部品のライセンスの文をそろえて、ここに足す（API.md「5. セキュリティ」のチェックリスト）。Apache License 2.0 の本文は https://www.apache.org/licenses/LICENSE-2.0 。

## React・React DOM（MIT）

```
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## scheduler（MIT）

```
MIT License

Copyright (c) Meta Platforms, Inc. and affiliates.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
