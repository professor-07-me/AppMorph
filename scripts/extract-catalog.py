"""Reads the Excel catalog into data/catalog.source.json without changing any cell."""
import json, pathlib, openpyxl
root = pathlib.Path(__file__).resolve().parent.parent
wb = openpyxl.load_workbook(root / 'docs/Any2EXE_Technology_Compatibility_Catalog.xlsx', read_only=True, data_only=True)
rows = list(wb['Technology Catalog'].iter_rows(values_only=True))
keys = ['id', 'category', 'combination', 'projectType', 'approach', 'notes', 'sourceStatus']
data = [dict(zip(keys, r)) for r in rows[1:]]
(root / 'data/catalog.source.json').write_text(json.dumps(data, indent=1, ensure_ascii=False))
print(len(data), 'entries')
