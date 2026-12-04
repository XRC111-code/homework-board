/* 插件：清空看板。两步确认（再点一次）防误触；按钮状态自己维护。 */
import { HOOKS } from "../core/kernel.js";

export default {
  id: "board.clear",
  name: "清空看板",
  setup(api) {
    let armed = false;
    let armTimer = null;
    let btnEl = null;
    let lblEl = null;

    const toast = msg => api.services.get("ui.toast")(msg);

    function subjectCount() {
      return api.services.get("board.api").subjectList().length;
    }

    function disarm() {
      armed = false;
      clearTimeout(armTimer);
      if (btnEl) btnEl.classList.remove("armed");
      if (lblEl) lblEl.textContent = "清空";
    }

    function doClear() {
      disarm();
      api.services.get("store.data").wipe(); // data:changed -> 看板重渲染
      toast("已清空");
    }

    api.commands.register({
      id: "board.clear", title: "清空全部作业",
      run: () => {
        if (!subjectCount()) { toast("当前还没有作业"); return; }
        if (!armed) {
          armed = true;
          if (btnEl) btnEl.classList.add("armed");
          if (lblEl) lblEl.textContent = "再点一次";
          toast("再点一次「清空」确认");
          clearTimeout(armTimer);
          armTimer = setTimeout(disarm, 3200);
          return;
        }
        doClear();
      }
    });

    api.hooks.contribute(HOOKS.TOPBAR_ACTIONS, {
      command: "board.clear", label: "清空", icon: "trash", title: "清空全部",
      order: 30,
      onMount(el) {
        btnEl = el;
        lblEl = el.querySelector(".lbl");
      }
    });
  }
};
