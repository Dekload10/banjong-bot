/**
 * Banjong Bot Pro - Avatar on Top Edition
 * วางรูปโปรไฟล์ไว้บนยอดแท่งกราฟ พร้อมแอนิเมชันติดตามที่ลื่นไหลที่สุด
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;
    if (request.method === "POST" && (url.pathname === "/" || url.pathname === "")) {
      try {
        const body = await request.json();
        const events = body.events || [];
        for (const event of events) {
          if (event.type === "message" && event.message.type === "text") await handleMessage(event, env);
          else if (event.type === "postback") await handlePostback(event, env);
        }
        return new Response("OK", { status: 200 });
      } catch (err) { return new Response("OK", { status: 200 }); }
    }
    try {
      if (url.pathname.includes("/ping")) return new Response("Banjong is Alive!");
      if (url.pathname.includes("/edit-task")) return new Response(generateEditHtml(origin), { headers: { "Content-Type": "text/html;charset=UTF-8" } });
      if (url.pathname.includes("/dashboard") || url.pathname === "/") return new Response(generateDashboardHtml(origin), { headers: { "Content-Type": "text/html;charset=UTF-8" } });
      const cors = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type" };
      if (request.method === "OPTIONS") return new Response("OK", { headers: cors });
      if (url.pathname.endsWith("/api/team-tasks")) {
        const { results } = await env.BANJONG_DB.prepare("SELECT id, COALESCE(user_name, user_id) as name, user_id, picture_url, task_detail, created_at, task_date FROM daily_tasks WHERE is_archived = 0 ORDER BY created_at DESC").all();
        return new Response(JSON.stringify(results || []), { headers: cors });
      }
      if (url.pathname.endsWith("/api/team-leaderboard")) {
        const { results } = await env.BANJONG_DB.prepare("SELECT user_name as name, picture_url as pic, COUNT(*) as total FROM daily_tasks GROUP BY user_id ORDER BY total DESC").all();
        return new Response(JSON.stringify(results || []), { headers: cors });
      }
      if (url.pathname.endsWith("/api/archive-task-web") && request.method === "POST") {
        const { taskId } = await request.json();
        await env.BANJONG_DB.prepare("UPDATE daily_tasks SET is_archived = 1 WHERE id = ?").bind(taskId).run();
        return new Response(JSON.stringify({ success: true }), { headers: cors });
      }
      if (url.pathname.endsWith("/api/undo-task-web") && request.method === "POST") {
        const { taskId } = await request.json();
        await env.BANJONG_DB.prepare("UPDATE daily_tasks SET is_archived = 0 WHERE id = ?").bind(taskId).run();
        return new Response(JSON.stringify({ success: true }), { headers: cors });
      }
      if (url.pathname.endsWith("/api/update-task-web") && request.method === "POST") {
        const { taskId, detail } = await request.json();
        await env.BANJONG_DB.prepare("UPDATE daily_tasks SET task_detail = ? WHERE id = ?").bind(detail, taskId).run();
        return new Response(JSON.stringify({ success: true }), { headers: cors });
      }
    } catch (err) { return new Response("Error", { status: 200 }); }
    return new Response("Ready", { status: 200 });
  }
};

async function handleMessage(event, env) {
  const userId = event.source.userId;
  const text = event.message.text.trim();
  const replyToken = event.replyToken;
  if (text === "สถิติทีม" || text === "สถิติ") {
    const stats = await env.BANJONG_DB.prepare("SELECT COUNT(*) as total FROM daily_tasks WHERE is_archived = 0").first();
    await replyText(replyToken, "📊 สรุปงานค้างทั้งทีมขณะนี้: " + (stats?.total || 0) + " รายการครับ", env);
  } else if (text === "วิธีใช้งาน") {
    const help = "ยินดีต้อนรับสู่ 'บรรจง' ครับ 🚀\n\n📝 [จดงานใหม่]\nพิมพ์ 'บรรจงจด: [รายละเอียดงาน]'\n\n👤 [จัดการงานของฉัน]\nกดปุ่มขวาล่างเพื่อดูรายการงานของคุณ\nสามารถ 'แก้ไข' หรือ 'ลบ' ได้ทันใจ\n\n📊 [กระดานทีม]\nกดปุ่มตรงกลางเพื่อดูงานของพนักงานทุกคนแบบ Real-time\n\n✅ [การปิดงาน]\nเมื่องานสำเร็จแล้ว ให้กด 'จัดเก็บ' ในหน้ากระดานทีมครับ";
    await replyText(replyToken, help, env);
  } else if (text.includes("จัดการงาน") || text.includes("งานของฉัน") || text === "Summary") {
    await sendPersonalSummary(replyToken, userId, env);
  } else if (text.startsWith("บรรจงจด") || text.startsWith("แจ้งงาน") || text.startsWith("แจ้ง")) {
    let detail = text.replace(/^บรรจงจด:|^บรรจงจด |^แจ้งงาน:|^แจ้งงาน |^แจ้ง:|^แจ้ง /, "").trim();
    if (detail.startsWith("%20")) detail = detail.substring(3).trim();
    if (detail.length >= 2) await saveTask(replyToken, userId, detail, env);
  }
}

async function handlePostback(event, env) {
  const data = new URLSearchParams(event.postback.data);
  const action = data.get("action");
  const taskId = data.get("taskId");
  if (action === "delete_confirm") {
    await env.BANJONG_DB.prepare("UPDATE daily_tasks SET is_archived = 1 WHERE id = ?").bind(taskId).run();
    const msg = { type: "text", text: "🗑️ บรรจงลบงาน ID #" + taskId + " เรียบร้อยครับ", quickReply: { items: [{ type: "action", action: { type: "postback", label: "↩️ กู้คืนงานที่ลบ", data: "action=undo_archive&taskId=" + taskId } }] } };
    await sendToLine(event.replyToken, [msg], env);
  }
  if (action === "undo_archive") {
    await env.BANJONG_DB.prepare("UPDATE daily_tasks SET is_archived = 0 WHERE id = ?").bind(taskId).run();
    await replyText(event.replyToken, "✅ กู้คืนงานเรียบร้อยครับ", env);
  }
}

async function saveTask(replyToken, userId, taskDetail, env) {
  const profile = await getProfile(userId, env);
  const thaiNow = new Date(new Date().getTime() + 7 * 60 * 60 * 1000);
  await env.BANJONG_DB.prepare("INSERT INTO daily_tasks (user_id, user_name, picture_url, task_date, task_detail, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(userId, profile.displayName || "Unknown", profile.pictureUrl || null, thaiNow.toISOString().split('T')[0], taskDetail, new Date().toISOString()).run();
  await replyText(replyToken, "✅ บรรจงจดไว้แล้วครับ\n📝 " + taskDetail, env);
}

async function sendPersonalSummary(replyToken, userId, env) {
  const profile = await getProfile(userId, env);
  const { results } = await env.BANJONG_DB.prepare("SELECT id, task_detail, created_at, task_date FROM daily_tasks WHERE user_id = ? AND is_archived = 0 ORDER BY created_at DESC LIMIT 10").bind(userId).all();
  if (!results || results.length === 0) return await replyText(replyToken, "ไม่มีงานค้างที่บรรจงจดไว้ครับ 📝", env);
  const thaiToday = new Date(new Date().getTime() + 7 * 60 * 60 * 1000).toISOString().split('T')[0];
  const contents = results.map(t => {
    const d = new Date(t.created_at);
    const timeStr = d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
    const dateStr = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
    const displayTime = dateStr + " " + timeStr;
    const editUrl = "https://liff.line.me/2009873087-2DE5mtCi/edit-task?taskId=" + t.id + "&oldText=" + encodeURIComponent(t.task_detail);
    return { type: "box", layout: "vertical", margin: "md", spacing: "none", contents: [ { type: "text", text: t.task_detail, wrap: true, size: "sm", color: "#333333" }, { type: "box", layout: "horizontal", margin: "xs", alignItems: "center", contents: [ { type: "text", text: "[" + dateStr + " " + timeStr + "] #" + t.id, size: "xxs", color: "#cccccc", flex: 1 }, { type: "box", layout: "vertical", borderWidth: "1px", borderColor: "#e2e8f0", cornerRadius: "5px", paddingAll: "3px", paddingStart: "8px", paddingEnd: "8px", flex: 0, margin: "xs", action: { type: "uri", label: "แก้ไข", uri: editUrl }, contents: [{ type: "text", text: "แก้ไข", size: "xxs", color: "#4a5568", align: "center" }] }, { type: "box", layout: "vertical", borderWidth: "1px", borderColor: "#fed7d7", cornerRadius: "5px", paddingAll: "3px", paddingStart: "8px", paddingEnd: "8px", flex: 0, margin: "xs", action: { type: "postback", label: "ลบ", data: "action=delete_confirm&taskId=" + t.id }, contents: [{ type: "text", text: "ลบ", size: "xxs", color: "#e53e3e", align: "center" }] } ] }, { type: "separator", margin: "xs", color: "#f8f8f8" } ] };
  });
  const bubble = { type: "bubble", size: "kilo", header: { type: "box", layout: "vertical", contents: [{ type: "text", text: "📋 รายการงานของฉัน", weight: "bold", size: "sm", color: "#06C755" }] }, body: { type: "box", layout: "vertical", spacing: "none", paddingAll: "lg", contents: contents } };
  await replyFlex(replyToken, "รายการงานของฉัน", bubble, env);
}

async function getProfile(userId, env) {
  const res = await fetch("https://api.line.me/v2/bot/profile/" + userId, { headers: { "Authorization": "Bearer " + env.LINE_CHANNEL_ACCESS_TOKEN } });
  return await res.json();
}
async function replyText(replyToken, text, env) { await sendToLine(replyToken, [{ type: "text", text }], env); }
async function replyFlex(replyToken, altText, contents, env) { await sendToLine(replyToken, [{ type: "flex", altText, contents }], env); }
async function sendToLine(replyToken, messages, env) {
  await fetch("https://api.line.me/v2/bot/message/reply", { method: "POST", headers: { "Content-Type": "application/json", "Authorization": "Bearer " + env.LINE_CHANNEL_ACCESS_TOKEN }, body: JSON.stringify({ replyToken, messages }) });
}

function generateDashboardHtml(origin) {
  return `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"><title>Banjong View</title><link href="https://fonts.googleapis.com/css2?family=Kanit:wght@300;400;600&display=swap" rel="stylesheet"><script src="https://cdn.jsdelivr.net/npm/chart.js"></script><style>body{font-family:'Kanit',sans-serif;background:#f7f9fc;margin:0;padding:12px;padding-bottom:100px}.header{margin-bottom:15px;border-bottom:2px solid #FF007F;padding-bottom:10px}h1{font-size:22px;color:#1a202c;margin:0}.stats-card{background:white;border-radius:20px;padding:20px;margin-bottom:20px;box-shadow:0 4px 15px rgba(0,0,0,0.05);border:1px solid #edf2f7;position:relative}.user-card{background:white;border-radius:15px;padding:15px;box-shadow:0 2px 10px rgba(0,0,0,0.03);margin-bottom:15px;border:1px solid #edf2f7}.user-header{display:flex;align-items:center;margin-bottom:10px}.user-avatar{width:35px;height:35px;border-radius:50%;margin-right:12px;border:2px solid #FF007F;object-fit:cover}.user-name{font-weight:600;color:#2d3748;font-size:16px}.task-item{display:flex;align-items:flex-start;padding:10px 0;border-bottom:1px solid #f8f9fa}.task-text{color:#2d3748;font-size:14px;line-height:1.5;flex:1}.btn-archive{color:#FF007F;font-size:11px;font-weight:600;border:1.5px solid;padding:3px 8px;border-radius:6px;background:white;margin-left:10px;white-space:nowrap}.refresh-btn{position:fixed;bottom:20px;right:20px;background:#1a202c;color:white;border:none;padding:12px 25px;border-radius:30px;font-size:14px;box-shadow:0 4px 10px rgba(0,0,0,0.2);z-index:90}#undo-toast{position:fixed;bottom:30px;left:50%;transform:translateX(-50%) translateY(100px);background:rgba(26,32,44,0.95);color:white;padding:12px 20px;border-radius:50px;font-size:14px;display:flex;align-items:center;box-shadow:0 10px 25px rgba(0,0,0,0.3);z-index:1000;transition:0.4s cubic-bezier(0.18, 0.89, 0.32, 1.28)}#undo-toast.show{transform:translateX(-50%) translateY(0)}</style><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script></head><body><div class="header"><h1>บรรจง • กระดานทีม</h1></div><div class="stats-card"><div style="font-size:13px;font-weight:600;color:#4a5568;margin-bottom:10px">📊 พลังการจดสะสม</div><canvas id="leaderboardChart" style="max-height:220px"></canvas></div><div id="undo-toast">✅ จัดเก็บเรียบร้อย <span onclick="undo()" style="color:#FF007F;margin-left:15px;font-weight:600;cursor:pointer">ยกเลิก</span></div><div id="task-list"><div style="text-align:center;padding:50px;color:#aaa">กำลังบรรจงดึงข้อมูล...</div></div><button class="refresh-btn" onclick="refreshAll()">🔄 Refresh</button><script>let myUserId=''; const API_BASE='${origin}'; let lastId=null; let chartInstance=null; async function refreshAll(){ await Promise.all([loadLeaderboard(), loadTasks()]); } async function loadLeaderboard(){ const res=await fetch(API_BASE+'/api/team-leaderboard'); const data=await res.json(); const ctx=document.getElementById('leaderboardChart').getContext('2d'); if(chartInstance) chartInstance.destroy(); const avatars = await Promise.all(data.map(d => { return new Promise((resolve) => { const img = new Image(); img.crossOrigin = "anonymous"; img.src = d.pic || 'https://profile.line-scdn.net/0m00000000000000000000'; img.onload = () => resolve(img); img.onerror = () => resolve(null); }); })); const avatarPlugin = { id: 'avatarPlugin', afterDraw: (chart) => { const ctx = chart.ctx; chart.data.datasets[0].data.forEach((val, i) => { const bar = chart.getDatasetMeta(0).data[i]; if (avatars[i]) { const x = bar.x; const y = bar.y - 25; ctx.save(); ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.closePath(); ctx.clip(); ctx.drawImage(avatars[i], x - 14, y - 14, 28, 28); ctx.restore(); ctx.strokeStyle = '#FF007F'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.stroke(); } }); } }; chartInstance = new Chart(ctx, { type: 'bar', data: { labels: data.map(d => d.name), datasets: [{ data: data.map(d => d.total), backgroundColor: 'rgba(255, 0, 127, 0.3)', borderColor: '#FF007F', borderWidth: 1.5, borderRadius: 6, barThickness: 32 }] }, plugins: [avatarPlugin], options: { layout: { padding: { top: 40 } }, plugins: { legend: { display: false }, tooltip: { enabled: true, callbacks: { label: (c) => ' ' + c.raw + ' งาน' } } }, scales: { y: { beginAtZero: true, ticks: { stepSize: 1, color: '#cbd5e0', font: { size: 10 } }, grid: { color: '#f0f2f5' } }, x: { ticks: { color: '#2d3748', font: { size: 11, weight: 'bold' } }, grid: { display: false } } } } }); } async function loadTasks(){ const res=await fetch(API_BASE+'/api/team-tasks?v='+Date.now()); const tasks=await res.json(); render(tasks); } function render(tasks){ const container=document.getElementById('task-list'); if(!tasks || tasks.length===0){ container.innerHTML='<div style="text-align:center;padding:50px;color:#ccc">ไม่มีรายการงานคงค้างครับ 📝</div>'; return; } const grouped={}; tasks.forEach(t=>{ if(!grouped[t.user_id]) grouped[t.user_id]={name:t.name,pic:t.picture_url,tasks:[]}; grouped[t.user_id].tasks.push(t); }); container.innerHTML=Object.values(grouped).map(user=> { const html=user.tasks.map(t=> { const d = new Date(t.created_at); const dateStr = d.toLocaleDateString('th-TH', {day:'numeric', month:'short'}); const timeStr = d.toLocaleTimeString('th-TH', {hour:'2-digit', minute:'2-digit', hour12:false, timeZone:'Asia/Bangkok'}); return '<div class="task-item"><span style="color:#cbd5e0;font-size:10px;margin-right:10px;margin-top:3px;white-space:nowrap">'+dateStr+' '+timeStr+'</span><div class="task-text">'+t.task_detail+'</div><span class="btn-archive" onclick="archive('+t.id+')">จัดเก็บ</span></div>'; }).join(''); return '<div class="user-card"><div class="user-header"><img src="'+(user.pic||'https://profile.line-scdn.net/0m00000000000000000000')+'" class="user-avatar" style="object-fit:cover"><div class="user-name">'+user.name+'</div></div><div class="task-list">'+html+'</div></div>'; }).join(''); } async function archive(id){ await fetch(API_BASE+'/api/archive-task-web',{method:'POST',body:JSON.stringify({taskId:id})}); lastId=id; document.getElementById('undo-toast').classList.add('show'); setTimeout(()=>document.getElementById('undo-toast').classList.remove('show'), 5000); loadTasks(); } async function undo(){ if(!lastId) return; await fetch(API_BASE+'/api/undo-task-web',{method:'POST',body:JSON.stringify({taskId:lastId})}); document.getElementById('undo-toast').classList.remove('show'); lastId=null; loadTasks(); } liff.init({liffId:"2009873087-2DE5mtCi"}).then(refreshAll);</script></body></html>`;
}

function generateEditHtml(origin) {
  return `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"><title>แก้ไขงาน</title><link href="https://fonts.googleapis.com/css2?family=Kanit:wght@300;400;600&display=swap" rel="stylesheet"><style>body{font-family:'Kanit',sans-serif;padding:25px;background:white}textarea{width:100%;height:200px;border:2px solid #edf2f7;border-radius:15px;padding:15px;font-size:16px;box-sizing:border-box;outline:none}textarea:focus{border-color:#FF007F}.btn-save{width:100%;background:#FF007F;color:white;border:none;padding:15px;border-radius:15px;font-size:18px;font-weight:600;margin-top:20px}.btn-cancel{width:100%;background:none;color:#a0aec0;border:none;margin-top:10px}</style><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script></head><body><div style="color:#a0aec0;margin-bottom:10px">✍️ แก้ไขรายละเอียดงาน</div><textarea id="tx"></textarea><button class="btn-save" onclick="save()">✅ บันทึกการแก้ไข</button><button class="btn-cancel" onclick="liff.closeWindow()">ยกเลิก</button><script>const API_BASE='${origin}'; let tid; async function init(){ await liff.init({liffId:"2009873087-2DE5mtCi"}); const p=new URLSearchParams(window.location.search); tid=p.get('taskId'); document.getElementById('tx').value=p.get('oldText')||''; } async function save(){ const detail=document.getElementById('tx').value.trim(); if(!detail)return; await fetch(API_BASE+'/api/update-task-web',{method:'POST',body:JSON.stringify({taskId:tid,detail})}); liff.sendMessages([{type:'text',text:'✅ แก้ไขงานสำเร็จเรียบร้อยครับ'}]).then(()=>liff.closeWindow()); } init();</script></body></html>`;
}
