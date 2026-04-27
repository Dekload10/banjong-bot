import requests
import json
import os
from PIL import Image

# CONFIG
TOKEN = "Yq6Cu/e85imsW1K9P0e1bsM2h5jsDLJgk/2w+dVvkOyUDhto99gUmtPx14LPhF3UaqmASog50qKEaBaWVbC3MtsrGUDwg1YPDVQajjtwnYEcvReQ5pGEOOCvegXrDs/sR9pLZqAKz7r5OQm9ygC+nwdB04t89/1O/w1cDnyilFU="
HEADERS = {"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"}
LIFF = "https://liff.line.me/2009873087-2DE5mtCi"
SOURCE_IMAGE = "/Users/panuwat/banjong-bot/assets/rich-menu/rich_menu.jpg"
READY_IMAGE = "/Users/panuwat/banjong-bot/assets/rich-menu/rich_menu_ready.jpg"

def prepare_image():
    print(f"Standardizing image size to 2500x1686...")
    img = Image.open(SOURCE_IMAGE)
    img = img.resize((2500, 1686), Image.Resampling.LANCZOS)
    img.save(READY_IMAGE, "JPEG", quality=95)
    return READY_IMAGE

def deploy():
    img_path = prepare_image()
    
    # 3x2 Grid Coordinates (Width 2500, Height 1686)
    # Each col: 2500/3 = 833.33px
    # Each row: 1686/2 = 843px
    w = 833
    h = 843
    
    data = {
        "size": {"width": 2500, "height": 1686},
        "selected": True,
        "name": "Banjong Pro 3x2 Grid",
        "chatBarText": "เมนูบรรจงจด",
        "areas": [
            # Row 1
            {"bounds": {"x": 0, "y": 0, "width": w, "height": h}, "action": {"type": "uri", "uri": LIFF}}, # กระดานทีม
            {"bounds": {"x": w, "y": 0, "width": w, "height": h}, "action": {"type": "uri", "uri": LIFF + "?filter=me"}}, # ของฉัน
            {"bounds": {"x": w*2, "y": 0, "width": 2500 - (w*2), "height": h}, "action": {"type": "uri", "uri": LIFF + "?view=stats"}}, # สถิติ/ผลงาน
            
            # Row 2
            {"bounds": {"x": 0, "y": h, "width": w, "height": h}, "action": {"type": "uri", "uri": LIFF + "?action=add"}}, # จดงานใหม่
            {"bounds": {"x": w, "y": h, "width": w, "height": h}, "action": {"type": "uri", "uri": LIFF + "?view=search"}}, # ค้นหางาน
            {"bounds": {"x": w*2, "y": h, "width": 2500 - (w*2), "height": h}, "action": {"type": "uri", "uri": LIFF + "?view=settings"}} # ตั้งค่า
        ]
    }

    print("Creating new rich menu...")
    res = requests.post("https://api.line.me/v2/bot/richmenu", headers=HEADERS, data=json.dumps(data))
    res_json = res.json()
    rid = res_json.get("richMenuId")
    
    if not rid:
        print(f"Error creating: {res.text}")
        return

    print(f"Uploading image {img_path} to {rid}...")
    with open(img_path, "rb") as f:
        requests.post(
            f"https://api-data.line.me/v2/bot/richmenu/{rid}/content",
            headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "image/jpeg"},
            data=f
        )
    
    print("Setting as default for all users...")
    requests.post(f"https://api.line.me/v2/bot/user/all/richmenu/{rid}", headers=HEADERS)
    
    # Force update for Admin/Testing accounts
    print("Updating priority users...")
    admins = ["Uf647eaa34a165c9b2d8c8d6a3ab81b9b", "Uf64704381395b078430a911a3608cc82"]
    for adm in admins:
        requests.post(f"https://api.line.me/v2/bot/user/{adm}/richmenu/{rid}", headers=HEADERS)
    
    print(f"\n✅ DEPLOY SUCCESS! Rich Menu ID: {rid}")

if __name__ == "__main__":
    deploy()
