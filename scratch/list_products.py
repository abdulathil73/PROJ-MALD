import urllib.request
import json

res = json.loads(urllib.request.urlopen('http://localhost:5000/api/products').read())
for i, p in enumerate(res):
    print(f"{i+1}. id={p.get('id')} name={p.get('name')}")
