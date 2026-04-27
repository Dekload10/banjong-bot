/**
 * Banjong Kanban Pro v10.5.0 (Clean Grid Edition)
 * - Optimized Project Selection with Flex-Wrap Chips
 * - Optimized Team Selection with 5-Column Grid (Perfect for 20+ members)
 * - Stable v10.4.0 base with no security/compaction regressions
 */

const LEADER_ID = "Uf647eaa34a165c9b2d8c8d6a3ab81b9b";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS,DELETE",
      "Access-Control-Allow-Headers": "Content-Type,x-user-id",
      "Content-Type": "application/json"
    };

    if (request.method === "OPTIONS") return new Response("OK", { headers: corsHeaders });

    // API: Webhook from LINE
    if (request.method === "POST" && (url.pathname === "/" || url.pathname === "")) {
      try {
        const body = await request.json();
        if (body.events) {
          for (const event of body.events) {
            if (event.type === "message" && event.message.type === "text") {
              const userId = event.source.userId;
              const text = event.message.text.trim();
              const isAuth = await env.BANJONG_DB.prepare("SELECT user_id FROM authorized_users WHERE user_id = ?").bind(userId).first();
              if (isAuth && (text.startsWith("จด") || text.startsWith("แจ้ง"))) {
                let detail = text.replace(/^จด:|^จด |^แจ้ง:|^แจ้ง /, "").trim();
                const profileRes = await fetch("https://api.line.me/v2/bot/profile/" + userId, { headers: { "Authorization": "Bearer " + env.LINE_CHANNEL_ACCESS_TOKEN } });
                const profile = profileRes.ok ? await profileRes.json() : { displayName: "Unknown" };
                const thaiNow = new Date(new Date().getTime() + 7 * 60 * 60 * 1000);
                await env.BANJONG_DB.prepare("INSERT INTO daily_tasks (user_id, user_name, picture_url, task_date, task_detail, created_at, status) VALUES (?, ?, ?, ?, ?, ?, 'todo')").bind(userId, profile.displayName, profile.pictureUrl || null, thaiNow.toISOString().split('T')[0], detail, new Date().toISOString()).run();
              }
            }
          }
        }
        return new Response("OK", { status: 200 });
      } catch (e) { return new Response(e.message, { status: 500 }); }
    }

    if (url.pathname.includes("/dashboard") || url.pathname === "/" || url.pathname === "") {
      return new Response(generateDashboardHtml(), { headers: { "Content-Type": "text/html;charset=UTF-8" } });
    }

    try {
      const userId = request.headers.get("x-user-id");
      if (!userId) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      if (url.pathname.endsWith("/api/team-tasks")) {
        const { results: tasks } = await env.BANJONG_DB.prepare(`
          SELECT t.*, t.user_name as name, p.name as project_name, p.color as project_color 
          FROM daily_tasks t 
          LEFT JOIN projects p ON t.project_id = p.id 
          WHERE t.is_archived = 0 AND t.is_deleted = 0 
          ORDER BY t.created_at DESC
        `).all();
        const { results: projects } = await env.BANJONG_DB.prepare("SELECT * FROM projects ORDER BY name").all();
        const { results: team } = await env.BANJONG_DB.prepare("SELECT u.user_id, u.user_name, (SELECT picture_url FROM daily_tasks WHERE user_id = u.user_id AND picture_url IS NOT NULL LIMIT 1) as picture_url FROM authorized_users u").all();
        return new Response(JSON.stringify({ tasks, projects, team, isLeader: userId === LEADER_ID, myUserId: userId }), { headers: corsHeaders });
      }
      
      if (url.pathname.endsWith("/api/update-status")) {
        const { taskId, newStatus } = await request.json();
        if (newStatus === 'archived' && userId !== LEADER_ID) return new Response("Forbidden", { status: 403 });
        await env.BANJONG_DB.prepare("UPDATE daily_tasks SET status = ?, is_archived = ? WHERE id = ?").bind(newStatus === 'archived' ? 'done' : newStatus, newStatus === 'archived' ? 1 : 0, taskId).run();
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (url.pathname.endsWith("/api/undo-action")) {
        const { taskId, action } = await request.json();
        if (action === 'delete') {
          await env.BANJONG_DB.prepare("UPDATE daily_tasks SET is_deleted = 0 WHERE id = ?").bind(taskId).run();
        } else if (action === 'archive') {
          await env.BANJONG_DB.prepare("UPDATE daily_tasks SET is_archived = 0 WHERE id = ?").bind(taskId).run();
        }
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (url.pathname.endsWith("/api/delete-task")) {
        const { taskId } = await request.json();
        const existing = await env.BANJONG_DB.prepare("SELECT user_id FROM daily_tasks WHERE id = ?").bind(taskId).first();
        if (userId !== LEADER_ID && existing.user_id !== userId) return new Response("Forbidden", { status: 403 });
        await env.BANJONG_DB.prepare("UPDATE daily_tasks SET is_deleted = 1 WHERE id = ?").bind(taskId).run();
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (url.pathname.endsWith("/api/add-task-web") || url.pathname.endsWith("/api/update-task-full")) {
        const { taskId, detail, blockers, project_id, assignee_id } = await request.json();
        let targetUserId = userId; 
        if (userId === LEADER_ID) targetUserId = (assignee_id && assignee_id !== "") ? assignee_id : userId;
        const userMaster = await env.BANJONG_DB.prepare("SELECT user_name FROM authorized_users WHERE user_id = ?").bind(targetUserId).first();
        const userHistory = await env.BANJONG_DB.prepare("SELECT picture_url FROM daily_tasks WHERE user_id = ? AND picture_url IS NOT NULL LIMIT 1").bind(targetUserId).first();
        const finalUserName = userMaster?.user_name || "Unknown";
        const finalPicUrl = userHistory?.picture_url || null;

        if (taskId) {
          const existing = await env.BANJONG_DB.prepare("SELECT user_id FROM daily_tasks WHERE id = ?").bind(taskId).first();
          if (userId !== LEADER_ID && existing.user_id !== userId) return new Response("Forbidden", { status: 403 });
          await env.BANJONG_DB.prepare("UPDATE daily_tasks SET task_detail = ?, blockers = ?, project_id = ?, user_id = ?, user_name = ?, picture_url = ? WHERE id = ?").bind(detail || "", blockers || null, project_id || null, targetUserId, finalUserName, finalPicUrl, taskId).run();
        } else {
          const thaiNow = new Date(new Date().getTime() + 7 * 60 * 60 * 1000);
          await env.BANJONG_DB.prepare(`
            INSERT INTO daily_tasks (user_id, user_name, picture_url, task_date, task_detail, created_at, status, blockers, project_id) 
            VALUES (?, ?, ?, ?, ?, ?, 'todo', ?, ?)
          `).bind(targetUserId, finalUserName, finalPicUrl, thaiNow.toISOString().split('T')[0], detail || "", new Date().toISOString(), blockers || null, project_id || null).run();
        }
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }

      if (url.pathname.endsWith("/api/manage-project")) {
        if (userId !== LEADER_ID) return new Response("Forbidden", { status: 403 });
        const { action, id, name, color } = await request.json();
        if (action === 'add') {
          await env.BANJONG_DB.prepare("INSERT INTO projects (name, color) VALUES (?, ?)").bind(name, color).run();
        } else if (action === 'edit') {
          await env.BANJONG_DB.prepare("UPDATE projects SET name = ?, color = ? WHERE id = ?").bind(name, color, id).run();
        } else if (action === 'delete') {
          await env.BANJONG_DB.prepare("UPDATE daily_tasks SET project_id = NULL WHERE project_id = ?").bind(id).run();
          await env.BANJONG_DB.prepare("DELETE FROM projects WHERE id = ?").bind(id).run();
        }
        return new Response(JSON.stringify({ success: true }), { headers: corsHeaders });
      }
    } catch (err) {
      return new Response(JSON.stringify({ error: err.message }), { status: 500, headers: corsHeaders });
    }
    return new Response("Not Found", { status: 404 });
  }
};

function generateDashboardHtml() {
  return `<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover"><title>Banjong Pro</title><link href="https://fonts.googleapis.com/css2?family=Kanit:wght@400;500;600;700&display=swap" rel="stylesheet"><style>
    :root { --primary: #FF007F; --primary-light: rgba(255, 0, 127, 0.08); --bg: #FDF9FB; --text: #1C1C1E; --sub: #8E8E93; --shadow: 0 4px 15px rgba(0,0,0,0.05); --note: #E8F5FF; --note-text: #007AFF; --my-task: #FFF9FA; }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body { font-family: 'Kanit', sans-serif; background: var(--bg); margin: 0; color: var(--text); overflow-x: hidden; }
    
    /* Splash Screen */
    #splash-screen { position: fixed; inset: 0; background: white; z-index: 5000; display: flex; flex-direction: column; align-items: center; justify-content: center; transition: opacity 0.6s ease-out, visibility 0.6s; }
    #splash-screen.fade-out { opacity: 0; visibility: hidden; }
    .pulse-logo { font-size: 32px; font-weight: 800; color: var(--primary); animation: logo-pulse 1.8s infinite ease-in-out; letter-spacing: -1px; }
    @keyframes logo-pulse { 0%, 100% { transform: scale(1); opacity: 0.8; } 50% { transform: scale(1.08); opacity: 1; } }

    .header { background: white; padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; position: sticky; top: 0; z-index: 110; border-bottom: 1px solid #FFECF3; }
    .header h1 { font-size: 17px; margin: 0; font-weight: 700; color: var(--primary); letter-spacing: -0.3px; }
    .header-actions { display: flex; align-items: center; gap: 12px; }
    
    .filter-group { display: flex; background: #F2F2F7; padding: 2px; border-radius: 12px; position: relative; width: 84px; height: 32px; }
    .filter-item { flex: 1; text-align: center; font-size: 11px; font-weight: 700; color: #AEAEB2; display: flex; align-items: center; justify-content: center; z-index: 1; transition: 0.2s; cursor: pointer; }
    .filter-item.active { color: var(--primary); }
    .filter-bg { position: absolute; top: 2px; left: 2px; width: calc(50% - 2px); height: calc(100% - 4px); background: white; border-radius: 10px; box-shadow: 0 2px 5px rgba(0,0,0,0.1); transition: 0.25s cubic-bezier(0.1, 0.5, 0.1, 1); }
    .filter-group.me .filter-bg { left: 50%; }
    
    .avatar-main { width: 34px; height: 34px; border-radius: 11px; border: 1.5px solid var(--primary); object-fit: cover; cursor: pointer; }
    
    .project-track { background: white; padding: 10px 15px; display: flex; gap: 10px; overflow-x: auto; border-bottom: 1px solid #F2F2F7; scrollbar-width: none; }
    .project-track::-webkit-scrollbar { display: none; }
    .project-mini { min-width: 105px; background: #FFF9FA; padding: 8px; border-radius: 10px; border: 1px solid #FFECF3; flex-shrink: 0; }
    .pj-name { font-size: 10px; font-weight: 700; display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .pj-bar-bg { height: 4px; background: #EEE; border-radius: 2px; overflow: hidden; margin-top: 4px; }
    .pj-bar-fill { height: 100%; background: var(--primary); transition: 0.5s; }

    .tabs { display: flex; background: white; position: sticky; top: 56px; z-index: 100; border-bottom: 1px solid #F2F2F7; padding: 0 10px; }
    .tab { flex: 1; text-align: center; padding: 14px 0; font-size: 12px; font-weight: 700; color: #AEAEB2; cursor: pointer; position: relative; display: flex; align-items: center; justify-content: center; gap: 6px; }
    .tab.active { color: var(--primary); }
    .tab.active::after { content: ''; position: absolute; bottom: 0; left: 20%; right: 20%; height: 3px; background: var(--primary); border-radius: 10px; }
    .badge { font-size: 9px; padding: 1px 6px; border-radius: 10px; background: #F2F2F7; color: #8E8E93; font-weight: 600; }
    .active .badge { background: var(--primary-light); color: var(--primary); }

    .user-group { background: white; margin: 10px 12px; border-radius: 14px; box-shadow: var(--shadow); overflow: hidden; }
    .user-header { display: flex; align-items: center; padding: 8px 12px; background: #FFF9FB; border-bottom: 0.5px solid #FFF0F6; font-size: 11px; font-weight: 700; color: var(--sub); }
    .user-pic { width: 18px; height: 18px; border-radius: 5px; margin-right: 8px; object-fit: cover; }
    .task-item { display: flex; align-items: center; padding: 10px 12px; border-bottom: 0.5px solid #FDF9FB; gap: 10px; }
    .task-item.is-me { border-left: 3.5px solid var(--primary); background: var(--my-task); }
    .task-body { flex: 1; min-width: 0; cursor: pointer; }
    .task-content { font-size: 14px; margin: 0; line-height: 1.35; color: var(--text); }
    .task-date { font-size: 10px; color: var(--sub); white-space: nowrap; margin-left: 8px; float: right; margin-top: 2px; }
    .task-note { background: var(--note); color: var(--note-text); font-size: 11px; padding: 6px 10px; border-radius: 8px; margin-top: 8px; display: block; white-space: pre-wrap; border-left: 3px solid var(--note-text); line-height: 1.4; }
    .pj-tag { font-size: 9px; font-weight: 700; color: white; padding: 1px 5px; border-radius: 4px; margin-bottom: 4px; display: inline-block; }
    .btn-side { width: 36px; height: 36px; border-radius: 10px; background: #F8F8F8; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; transition: transform 0.15s, background 0.15s; }
    .btn-side:active { transform: scale(0.9); background: #EFEFF4; }
    
    #sheet-bg { position: fixed; inset: 0; background: rgba(0,0,0,0.35); z-index: 1000; display: none; backdrop-filter: blur(2px); }
    #bottom-sheet, #settings-sheet, #profile-sheet { position: fixed; bottom: 0; left: 0; right: 0; background: white; border-radius: 25px 25px 0 0; padding: 25px 20px 35px; transform: translateY(100%); transition: 0.3s cubic-bezier(0.15, 0.45, 0.15, 1); z-index: 1001; max-height: 92vh; overflow-y: auto; }
    body.editing #bottom-sheet, body.setting #settings-sheet, body.profiling #profile-sheet { transform: translateY(0); }
    
    .menu-item { display: flex; align-items: center; gap: 15px; padding: 16px; border-radius: 15px; background: #F8F8F8; margin-bottom: 12px; font-weight: 600; cursor: pointer; transition: 0.2s; }
    .menu-item:active { transform: scale(0.98); background: #EFEFF4; }
    
    .input-box { width: 100%; border: 1.5px solid #F2F2F7; border-radius: 12px; padding: 12px; font-family: inherit; font-size: 16px; outline: none; background: #FAFAFA; margin-bottom: 12px; transition: border-color 0.2s; }
    .input-box:focus { border-color: var(--primary); background: white; }
    
    /* Project List Redesign */
    .pj-list-item { display: flex; justify-content: space-between; align-items: center; padding: 8px 12px; background: #FAFAFA; border: 1px solid #F2F2F7; border-radius: 12px; margin-bottom: 6px; }
    .action-btn-sm { width: 30px; height: 30px; border-radius: 8px; display: flex; align-items: center; justify-content: center; cursor: pointer; border: none; transition: 0.2s; }
    .action-btn-sm:active { transform: scale(0.85); }
    .btn-edit { color: #007AFF; background: #E8F5FF; }
    .btn-del { color: #FF3B30; background: #FFF0F0; }
    
    .fab-add { position: fixed; bottom: 25px; right: 20px; width: 56px; height: 56px; background: var(--primary); border-radius: 18px; display: flex; align-items: center; justify-content: center; border: none; box-shadow: 0 8px 20px rgba(255,0,127,0.3); z-index: 500; transition: transform 0.2s; }
    .fab-add:active { transform: scale(0.9); }
    .btn-delete { width: 44px; height: 44px; border-radius: 12px; background: #FFF0F0; color: #FF3B30; border: none; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: 0.2s; }
    .btn-delete:active { transform: scale(0.9); }
    
    #undo-toast { position: fixed; bottom: 100px; left: 20px; right: 20px; background: #333; color: white; padding: 12px 20px; border-radius: 15px; display: flex; justify-content: space-between; align-items: center; font-size: 13px; z-index: 2000; transform: translateY(200px); transition: 0.4s cubic-bezier(0.1, 0.5, 0.1, 1); box-shadow: 0 10px 25px rgba(0,0,0,0.2); }
    #undo-toast.show { transform: translateY(0); }
    .undo-btn { color: var(--primary); font-weight: 700; cursor: pointer; padding: 5px 10px; transition: 0.2s; }

    /* Project Manager Form Styling */
    #pj-form-area { transition: 0.3s; border: 1px solid #FFECF3; padding: 12px !important; margin-top: 5px; }
    #pj-form-area.editing { border: 1.5px solid #007AFF; background: #F7FAFF; }
    .pj-list-empty { text-align: center; padding: 15px; color: #AEAEB2; font-size: 11px; }
    .color-input-group { display: flex; align-items: center; gap: 8px; background: #F8F8F8; padding: 6px 10px; border-radius: 10px; margin-bottom: 12px; }
    .hex-input { border: none; background: none; font-family: monospace; font-size: 13px; font-weight: 600; width: 75px; outline: none; color: var(--text); }

    /* Premium Form Inputs - GRID POWER */
    .chips-container { display: flex; gap: 8px; flex-wrap: wrap; padding-bottom: 5px; margin-bottom: 12px; }
    .chip { padding: 8px 16px; border-radius: 20px; font-size: 12px; font-weight: 600; background: #F2F2F7; color: #8E8E93; cursor: pointer; transition: 0.2s; border: 1px solid transparent; }
    .chip.active { background: var(--primary-light); color: var(--primary); border-color: var(--primary); box-shadow: 0 2px 8px rgba(255,0,127,0.1); }
    
    .avatar-list { display: grid; grid-template-columns: repeat(5, 1fr); gap: 12px; padding-bottom: 5px; margin-bottom: 12px; }
    .avatar-opt { display: flex; flex-direction: column; align-items: center; gap: 4px; cursor: pointer; opacity: 0.5; transition: 0.25s; }
    .avatar-opt.active { opacity: 1; }
    .avatar-opt img, .avatar-opt .no-pic { width: 44px; height: 44px; border-radius: 16px; object-fit: cover; border: 2.5px solid transparent; transition: 0.25s; }
    .avatar-opt.active img, .avatar-opt.active .no-pic { border-color: var(--primary); transform: scale(1.08); box-shadow: 0 5px 15px rgba(255,0,127,0.15); }
    .avatar-opt .no-pic { background: #F2F2F7; color: #AEAEB2; display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 700; }
    .avatar-opt span { font-size: 9px; font-weight: 600; color: var(--sub); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; width: 100%; text-align: center; }
    .avatar-opt.active span { color: var(--text); font-weight: 700; }
    
    /* Sleek action row */
    .sheet-action-row { display: flex; gap: 10px; margin-top: 15px; }
    .btn-cancel { flex: 1; background: #F2F2F7; border: none; border-radius: 14px; font-weight: 700; color: #8E8E93; height: 50px; transition: 0.2s; cursor: pointer; }
    .btn-cancel:active { transform: scale(0.97); }
    .btn-save { flex: 2; background: var(--primary); color: white; border: none; border-radius: 14px; font-weight: 700; height: 50px; box-shadow: 0 4px 15px rgba(255,0,127,0.2); transition: 0.2s; cursor: pointer; }
    .btn-save:active { transform: scale(0.97); }
    .btn-mic-pulse { animation: mic-pulse 1.2s infinite ease-in-out; background: var(--primary) !important; color: white !important; }
    @keyframes mic-pulse { 0% { box-shadow: 0 0 0 0 rgba(255, 0, 127, 0.4); transform: scale(1); } 70% { box-shadow: 0 0 0 12px rgba(255, 0, 127, 0); transform: scale(1.05); } 100% { box-shadow: 0 0 0 0 rgba(255, 0, 127, 0); transform: scale(1); } }

  </style><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script></head><body>
  
  <div id="splash-screen">
    <div class="pulse-logo">บรรจง Pro</div>
    <p style="font-size:12px; color:#AEAEB2; margin-top:15px; font-weight:500;">กำลังเตรียมข้อมูลทีม...</p>
  </div>

  <div class="header"><h1>บรรจง Pro</h1><div class="header-actions"><div id="filter-group" class="filter-group all" onclick="toggleFilter()"><div class="filter-bg"></div><div class="filter-item active" id="f-all">ทีม</div><div class="filter-item" id="f-me">ฉัน</div></div><img id="my-avatar" class="avatar-main" src="https://cdn-icons-png.flaticon.com/512/149/149071.png" onclick="openProfileMenu()"></div></div>
  <div id="project-dashboard" class="project-track"></div>
  <div class="tabs"><div class="tab" id="tab-todo" onclick="switchLane('todo')">TODO <span class="badge" id="b-todo">0</span></div><div class="tab" id="tab-doing" onclick="switchLane('doing')">DOING <span class="badge" id="b-doing">0</span></div><div class="tab" id="tab-done" onclick="switchLane('done')">DONE <span class="badge" id="b-done">0</span></div></div>
  <div id="app-content"></div>
  <button class="fab-add" onclick="openAddSheet()"><svg viewBox="0 0 24 24" width="24" height="24" stroke="white" stroke-width="3" fill="none"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg></button>
  <div id="undo-toast"><span id="undo-msg">ทำรายการแล้ว</span><div class="undo-btn" onclick="triggerUndo()">กู้คืน</div></div>
  <div id="sheet-bg" onclick="closeAll()"></div>
  
  <div id="profile-sheet">
    <div style="text-align:center; margin-bottom:25px;"><img id="menu-avatar" style="width:64px; height:64px; border-radius:22px; border:3.5px solid var(--primary); object-fit:cover;"><h3 id="menu-name" style="margin:12px 0 0; font-size:18px;">...</h3><p id="menu-status" style="font-size:12px; color:var(--sub); margin:4px 0;">ทีมงานบรรจง</p></div>
    <div id="admin-options" style="display:none;"><div class="menu-item" onclick="openSettings()"><span style="font-size:22px;">⚙️</span> จัดการรายชื่อโปรเจกต์</div></div>
    <div class="menu-item" style="background:#F2F2F7; color:var(--sub); justify-content:center; margin-top:10px;" onclick="closeAll()">ปิดเมนู</div>
  </div>

  <div id="settings-sheet">
    <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
      <h3 style="margin:0; font-size:16px;">⚙️ ตั้งค่าโปรเจกต์</h3>
      <button class="action-btn-sm" style="background:#F2F2F7; color:var(--sub);" onclick="closeAll()">✕</button>
    </div>
    
    <div id="pj-manager-list" style="margin-bottom:15px; max-height:180px; overflow-y:auto; padding:2px;"></div>
    
    <div id="pj-form-area" style="background:#FDFDFD; border-radius:15px; margin-top:5px;">
      <h4 id="pj-form-title" style="margin:0 0 10px; font-size:13px; color:var(--primary);">+ เพิ่มโปรเจกต์</h4>
      
      <input id="new-pj-name" type="text" class="input-box" placeholder="ชื่อโปรเจกต์..." style="margin-bottom:10px; padding:10px; font-size:14px;">
      
      <div class="color-input-group">
        <label style="font-size:11px; font-weight:700; color:var(--sub); flex:1;">สีโปรเจกต์</label>
        <input id="new-pj-hex" type="text" class="hex-input" value="#FF007F" oninput="syncColor('hex')">
        <input id="new-pj-color" type="color" style="border:none; width:30px; height:24px; padding:0; background:none; cursor:pointer;" value="#FF007F" oninput="syncColor('picker')">
      </div>
      
      <div style="display:flex; gap:8px;">
        <button id="pj-submit-btn" class="btn-save" style="height:40px; font-size:13px;" onclick="manageProject('add')">เพิ่มโปรเจกต์</button>
        <button id="pj-submit-btn-edit" class="btn-save" style="height:40px; font-size:13px; background:#007AFF; display:none;" onclick="manageProject('edit')">บันทึก</button>
        <button id="pj-cancel-btn" class="btn-cancel" style="height:40px; font-size:13px; padding:0 15px; display:none;" onclick="resetPjForm()">ยกเลิก</button>
      </div>
    </div>
  </div>

  <div id="bottom-sheet">
    <div style="display:flex; justify-content:space-between; align-items:flex-start; margin-bottom:10px;">
      <h3 id="sheet-title" style="margin:0; font-size:17px;">จัดการงาน</h3>
      <button id="delete-btn" style="display:none;" class="btn-delete" onclick="handleDelete()"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg></button>
    </div>
    
    <label style="font-size:12px; font-weight:700; color:var(--sub); margin-bottom:6px; display:block;">เนื้องาน</label>
    <textarea id="edit-text" class="input-box" style="height:80px; resize:none;" placeholder="ต้องทำอะไร..."></textarea>
    
    <label style="font-size:12px; font-weight:700; color:var(--sub); margin-bottom:6px; display:block;">โปรเจกต์</label>
    <div id="project-chips" class="chips-container"></div>
    <input type="hidden" id="edit-project" value="">

    <div id="assignee-area" style="display:none; margin-top:5px;">
      <label style="font-size:12px; font-weight:700; color:var(--sub); margin-bottom:6px; display:block;">มอบหมายให้</label>
      <div id="assignee-avatars" class="avatar-list"></div>
      <input type="hidden" id="edit-assignee" value="">
    </div>

    <label style="font-size:12px; font-weight:700; color:var(--sub); margin-top:5px; margin-bottom:6px; display:block;">หมายเหตุ / Comment</label>
    <textarea id="edit-blockers" class="input-box" style="height:70px; border-color:#E8F5FF; background:#F9FCFF;" placeholder="เพิ่มคอมเมนต์..."></textarea>
    
    <div class="sheet-action-row">
      <button id="btn-mic" style="width:48px; height:48px; border-radius:14px; background:var(--primary-light); color:var(--primary); border:none; display:flex; align-items:center; justify-content:center; cursor:pointer; transition:0.2s;" onclick="toggleMic()"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="23"></line></svg></button>
      <button class="btn-cancel" onclick="closeAll()">ยกเลิก</button>
      <button class="btn-save" onclick="handleSave()">บันทึก</button>
    </div>
  </div>

  <script>
    const API_URL = window.location.origin;
    const urlParams = new URLSearchParams(window.location.search);
    let myUserId = ''; let tasksData = []; let projects = []; let team = []; let currentLane = 'todo'; let currentFilter = urlParams.get('filter') === 'me' ? 'me' : 'all'; isLeader = false; let currentEditId = null; let currentPjEditId = null; let lastAction = null; let undoTimeout = null;
    
    function hideSplash() {
      const splash = document.getElementById('splash-screen');
      if(splash) splash.classList.add('fade-out');
    }
    setTimeout(hideSplash, 8000);

    function formatTime(isoStr) { if(!isoStr) return ''; const d = new Date(isoStr); return d.toLocaleDateString('th-TH', {day:'numeric', month:'short'}) + ' ' + d.toLocaleTimeString('th-TH', {hour:'2-digit', minute:'2-digit'}); }
    
    async function loadData() {
      if(!myUserId) return;
      try {
        const res = await fetch(API_URL + '/api/team-tasks', { headers: { 'x-user-id': myUserId } });
        const data = await res.json();
        tasksData = data.tasks; projects = data.projects; team = data.team; isLeader = data.isLeader;
        if(isLeader) { document.getElementById('admin-options').style.display = 'block'; document.getElementById('menu-status').innerText = 'หัวหน้าทีมบรรจง'; }
        render(); updateProjectStats(); setupFormOptions(); renderProjectManager();
        hideSplash(); 
      } catch(e) { console.error(e); hideSplash(); }
    }

    function toggleFilter() {
      currentFilter = (currentFilter === 'all') ? 'me' : 'all';
      const group = document.getElementById('filter-group');
      group.className = 'filter-group ' + currentFilter;
      document.getElementById('f-all').classList.toggle('active', currentFilter === 'all');
      document.getElementById('f-me').classList.toggle('active', currentFilter === 'me');
      render();
    }

    function openProfileMenu() { document.body.classList.add('profiling'); document.getElementById('sheet-bg').style.display='block'; }
    function openSettings() { document.body.classList.remove('profiling'); document.body.classList.add('setting'); }
    function closeAll() { document.body.classList.remove('editing', 'setting', 'profiling'); document.getElementById('sheet-bg').style.display='none'; resetPjForm(); }

    function setupFormOptions() {
      // Setup Project Chips (Flex Wrap)
      let pjHtml = '<div class="chip active" id="chip-pj-" onclick="selectProject(\\'\\')">งานทั่วไป</div>';
      projects.forEach(p => {
        pjHtml += '<div class="chip" id="chip-pj-'+p.id+'" onclick="selectProject(\\''+p.id+'\\')">'+p.name+'</div>';
      });
      document.getElementById('project-chips').innerHTML = pjHtml;

      // Setup Assignee Avatars (Grid 5)
      if(isLeader) {
        document.getElementById('assignee-area').style.display = 'block';
        let tmHtml = '<div class="avatar-opt active" id="av-" onclick="selectAssignee(\\'\\')"><div class="no-pic">👤</div><span>ฉัน</span></div>';
        team.forEach(m => { 
          if(m.user_id !== myUserId) {
            let picHtml = m.picture_url ? '<img src="'+m.picture_url+'">' : '<div class="no-pic">'+m.user_name.substring(0,1).toUpperCase()+'</div>';
            tmHtml += '<div class="avatar-opt" id="av-'+m.user_id+'" onclick="selectAssignee(\\''+m.user_id+'\\')">'+picHtml+'<span>'+m.user_name.split(' ')[0]+'</span></div>';
          }
        });
        document.getElementById('assignee-avatars').innerHTML = tmHtml;
      }
    }

    function selectProject(id) {
      document.getElementById('edit-project').value = id;
      document.querySelectorAll('#project-chips .chip').forEach(c => c.classList.remove('active'));
      const el = document.getElementById('chip-pj-' + id);
      if(el) el.classList.add('active');
    }

    function selectAssignee(userId) {
      document.getElementById('edit-assignee').value = userId;
      document.querySelectorAll('#assignee-avatars .avatar-opt').forEach(a => a.classList.remove('active'));
      const el = document.getElementById('av-' + userId);
      if(el) el.classList.add('active');
    }

    function updateProjectStats() {
      let html = '';
      projects.forEach(p => {
        const pTasks = tasksData.filter(t => t.project_id === p.id);
        if(pTasks.length > 0) {
          const done = pTasks.filter(t => t.status === 'done').length;
          const pct = Math.round((done / pTasks.length) * 100);
          html += '<div class="project-mini"><span class="pj-name" style="color:'+(p.color||'var(--primary)')+'">'+p.name+'</span><div style="display:flex; justify-content:space-between; align-items:center;"><span class="pj-percent">'+pct+'%</span><small style="font-size:8px;color:var(--sub);">'+done+'/'+pTasks.length+'</small></div><div class="pj-bar-bg"><div class="pj-bar-fill" style="width:'+pct+'%; background:'+(p.color || 'var(--primary)')+';"></div></div></div>';
        }
      });
      document.getElementById('project-dashboard').innerHTML = html || '<div style="font-size:11px;color:var(--sub);padding:5px;">ยังไม่มีงานโปรเจกต์</div>';
    }

    function renderProjectManager() {
      let html = '';
      projects.forEach(p => {
        html += '<div class="pj-list-item"><div style="display:flex; align-items:center; gap:10px;"><div style="width:14px; height:14px; border-radius:4px; background:'+(p.color||'#CCC')+'; border: 1px solid rgba(0,0,0,0.05);"></div><span style="font-size:14px; font-weight:600; color:var(--text);">'+p.name+'</span></div><div style="display:flex; gap:8px;">';
        html += '<button class="action-btn-sm btn-edit" onclick="startEditProject('+p.id+', \\''+p.name+'\\', \\''+p.color+'\\')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg></button>';
        html += '<button class="action-btn-sm btn-del" onclick="manageProject(\\'delete\\', '+p.id+')"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg></button>';
        html += '</div></div>';
      });
      document.getElementById('pj-manager-list').innerHTML = html || '<div style="text-align:center; padding:20px; color:var(--sub); font-size:12px;">ยังไม่มีโปรเจกต์</div>';
    }

    function syncColor(type) {
      const hex = document.getElementById('new-pj-hex');
      const picker = document.getElementById('new-pj-color');
      if(type === 'hex') {
        let val = hex.value;
        if(val.indexOf('#') !== 0) val = '#' + val;
        if(/^#[0-9A-F]{6}$/i.test(val)) picker.value = val;
      } else {
        hex.value = picker.value.toUpperCase();
      }
    }

    function startEditProject(id, n, c) { 
      currentPjEditId = id; 
      document.getElementById('pj-form-title').innerText = '📝 แก้ไขโปรเจกต์'; 
      document.getElementById('pj-form-area').classList.add('editing');
      document.getElementById('new-pj-name').value = n; 
      document.getElementById('new-pj-color').value = c; 
      document.getElementById('new-pj-hex').value = c.toUpperCase();
      document.getElementById('pj-submit-btn').style.display = 'none'; 
      document.getElementById('pj-submit-btn-edit').style.display = 'block'; 
      document.getElementById('pj-cancel-btn').style.display = 'block'; 
    }
    function resetPjForm() { 
      currentPjEditId = null; 
      document.getElementById('pj-form-title').innerText = '+ เพิ่มโปรเจกต์ใหม่'; 
      document.getElementById('pj-form-area').classList.remove('editing');
      document.getElementById('new-pj-name').value = ''; 
      document.getElementById('new-pj-color').value = '#FF007F';
      document.getElementById('new-pj-hex').value = '#FF007F';
      document.getElementById('pj-submit-btn').style.display = 'block'; 
      document.getElementById('pj-submit-btn-edit').style.display = 'none'; 
      document.getElementById('pj-cancel-btn').style.display = 'none'; 
    }
    async function manageProject(action, id) { 
      const n = document.getElementById('new-pj-name').value; 
      const c = document.getElementById('new-pj-hex').value; 
      if(action !== 'delete' && !n) return; 
      if(action === 'delete' && !confirm('⚠️ ยืนยันการลบโปรเจกต์นี้?')) return; 
      
      const btn = (action === 'edit') ? document.getElementById('pj-submit-btn-edit') : document.getElementById('pj-submit-btn');
      const originalText = btn ? btn.innerText : '';
      if(btn) { btn.innerText = 'กำลังบันทึก...'; btn.disabled = true; }

      try {
        const res = await fetch(API_URL+'/api/manage-project', {
          method:'POST', 
          body:JSON.stringify({action, id: id || currentPjEditId, name:n, color:c}), 
          headers:{'Content-Type':'application/json', 'x-user-id':myUserId}
        }); 
        if(res.ok) { 
          resetPjForm(); 
          await loadData(); 
        } 
      } catch(e) {
        console.error(e);
        alert('เกิดข้อผิดพลาดในการบันทึกข้อมูล');
      } finally {
        if(btn) { btn.innerText = originalText; btn.disabled = false; }
      }
    }
    
    function switchLane(l) { currentLane = l; render(); }
    function render() {
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tab-' + currentLane));
      const forBadge = (currentFilter === 'me') ? tasksData.filter(t => t.user_id === myUserId) : tasksData;
      ['todo', 'doing', 'done'].forEach(s => { const b = document.getElementById('b-'+s); if(b) b.innerText = forBadge.filter(t => t.status === s).length; });
      let html = ''; const laneTasks = forBadge.filter(t => t.status === currentLane);
      if(laneTasks.length === 0) html = '<div style="text-align:center; padding:80px 20px; color:#AEAEB2; font-size:13px;">ไม่มีงานค้าง</div>';
      else {
        const grouped = {}; laneTasks.forEach(t => { if(!grouped[t.user_id]) grouped[t.user_id] = {name:t.user_name, pic:t.picture_url, tasks:[]}; grouped[t.user_id].tasks.push(t); });
        Object.values(grouped).forEach(user => {
          html += '<div class="user-group"><div class="user-header"><img src="'+(user.pic || 'https://cdn-icons-png.flaticon.com/512/149/149071.png')+'" class="user-pic"><span>'+user.name+'</span></div>';
          user.tasks.forEach(t => {
            const isMe = t.user_id === myUserId; let btnHtml = '';
            if(currentLane === 'todo') btnHtml = '<div class="btn-side" onclick="moveTask('+t.id+', \\'doing\\')" style="color:#007AFF;"><svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="3" fill="none"><polyline points="9 18 15 12 9 6"></polyline></svg></div>';
            else if(currentLane === 'doing') btnHtml = '<div class="btn-side" onclick="moveTask('+t.id+', \\'done\\')" style="color:#28CD41;"><svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="3" fill="none"><polyline points="20 6 9 17 4 12"></polyline></svg></div>';
            else if(currentLane === 'done' && isLeader) btnHtml = '<div class="btn-side" onclick="showUndoToast('+t.id+', \\'archive\\')" style="color:var(--primary);"><svg viewBox="0 0 24 24" width="16" height="16" stroke="currentColor" stroke-width="2.5" fill="none"><path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4"/></svg></div>';
            let pjTag = t.project_name ? '<span class="pj-tag" style="background:'+(t.project_color || 'var(--primary)')+';">'+t.project_name+'</span> ' : '';
            let noteHtml = t.blockers ? '<div class="task-note">💬 ' + t.blockers + '</div>' : '';
            html += '<div class="task-item '+(isMe?'is-me':'')+'"><div class="task-body" onclick="openEdit('+t.id+')"><div class="task-meta"><span class="task-date">'+formatTime(t.created_at)+'</span></div><div class="task-main"><p class="task-content">'+pjTag+t.task_detail+'</p></div>'+noteHtml+'</div>'+btnHtml+'</div>';
          });
          html += '</div>';
        });
      }
      document.getElementById('app-content').innerHTML = html;
    }

    function showUndoToast(id, type) {
      if(undoTimeout) clearTimeout(undoTimeout);
      lastAction = { id, type };
      document.getElementById('undo-msg').innerText = (type === 'delete') ? 'ลบงานเรียบร้อยแล้ว' : 'จัดเก็บงานเรียบร้อยแล้ว';
      document.getElementById('undo-toast').classList.add('show');
      tasksData = tasksData.filter(t => t.id !== id);
      render(); updateProjectStats();
      undoTimeout = setTimeout(async () => {
        const endpoint = (type === 'delete') ? '/api/delete-task' : '/api/update-status';
        const body = (type === 'delete') ? {taskId:id} : {taskId:id, newStatus:'archived'};
        await fetch(API_URL + endpoint, {method:'POST', body:JSON.stringify(body), headers:{'Content-Type':'application/json', 'x-user-id':myUserId}});
        document.getElementById('undo-toast').classList.remove('show');
        lastAction = null;
      }, 5000);
    }

    async function triggerUndo() { if(!lastAction) return; clearTimeout(undoTimeout); document.getElementById('undo-toast').classList.remove('show'); await loadData(); lastAction = null; }
    async function moveTask(id, next) { const res = await fetch(API_URL+'/api/update-status', {method:'POST', body:JSON.stringify({taskId:id, newStatus:next}), headers:{'Content-Type':'application/json', 'x-user-id':myUserId}}); if(res.ok) { currentLane = next; await loadData(); } }
    
    function openAddSheet() { currentEditId = null; document.getElementById('edit-text').value = ''; document.getElementById('edit-blockers').value = ''; selectProject(''); if(isLeader) selectAssignee(''); document.getElementById('delete-btn').style.display = 'none'; document.body.classList.add('editing'); document.getElementById('sheet-bg').style.display='block'; }
    
    function openEdit(id) { 
      const t = tasksData.find(x => x.id === id); if(!t) return; 
      currentEditId = id; 
      document.getElementById('edit-text').value = t.task_detail; 
      document.getElementById('edit-blockers').value = t.blockers || ''; 
      selectProject(t.project_id || ''); 
      if(isLeader) selectAssignee((t.user_id === myUserId) ? "" : t.user_id);
      document.getElementById('delete-btn').style.display = (isLeader || t.user_id === myUserId) ? 'flex' : 'none';
      document.body.classList.add('editing'); document.getElementById('sheet-bg').style.display='block'; 
    }
    
    function handleDelete() { closeAll(); showUndoToast(currentEditId, 'delete'); }
    
    async function handleSave() { 
      try { 
        const detail = document.getElementById('edit-text').value.trim(); 
        const blockers = document.getElementById('edit-blockers').value.trim(); 
        const project_id = document.getElementById('edit-project').value; 
        const assignee_id = isLeader ? document.getElementById('edit-assignee').value : null; 
        if(!detail) return; 
        const res = await fetch(API_URL + (currentEditId ? '/api/update-task-full' : '/api/add-task-web'), { method:'POST', body:JSON.stringify({taskId:currentEditId, detail, blockers, project_id, assignee_id}), headers:{'Content-Type':'application/json', 'x-user-id':myUserId}}); 
        if(res.ok) { closeAll(); await loadData(); } else { alert('ไม่สามารถบันทึกได้ครับ'); } 
      } catch(e) { alert('Save Error: ' + e.message); } 
    }
    
    function toggleMic() { 
      const btn = document.getElementById('btn-mic');
      const rec = new (window.SpeechRecognition || window.webkitSpeechRecognition)(); 
      rec.lang = 'th-TH'; 
      rec.onstart = () => btn.classList.add('btn-mic-pulse'); 
      rec.onresult = (e) => { const t = e.results[0][0].transcript; if(t) document.getElementById('edit-text').value += t; }; 
      rec.onend = () => btn.classList.remove('btn-mic-pulse'); 
      rec.start(); 
    }
    liff.init({ liffId: "2009873087-2DE5mtCi" }).then(async () => { if (!liff.isLoggedIn()) { liff.login(); return; } 
      if (currentFilter === 'me') {
        document.getElementById('filter-group').className = 'filter-group me';
        document.getElementById('f-all').classList.remove('active');
        document.getElementById('f-me').classList.add('active');
      }
      const p = await liff.getProfile(); myUserId = p.userId; document.getElementById('my-avatar').src = p.pictureUrl; document.getElementById('menu-avatar').src = p.pictureUrl; document.getElementById('menu-name').innerText = p.displayName; await loadData(); 
      if (urlParams.get('action') === 'add') openAddSheet();
      if (urlParams.get('view') === 'settings') {
        document.getElementById('sheet-bg').style.display = 'block';
        openSettings();
      }
    }).catch(err => { console.error(err); hideSplash(); });
  </script></body></html>`;
}
