// utils/db.js
// 小程序端单次 get 最多返回 20 条记录，这里按页拉取（默认最多 50 页 1000 条）
// 违约统计、每日次数统计依赖“全量记录”，分页上限设得过小会漏掉历史记录导致规则失效。
const PAGE_SIZE = 20;
const DEFAULT_MAX_PAGES = 50;

function fetchAll(collectionName, where, options) {
  const opts = options || {};
  const maxPages = opts.maxPages || DEFAULT_MAX_PAGES;
  const db = wx.cloud.database();
  const all = [];

  function next(page) {
    if (page >= maxPages) return Promise.resolve(all);
    let query = db.collection(collectionName).where(where || {});
    if (opts.orderBy && opts.orderBy.field) {
      query = query.orderBy(opts.orderBy.field, opts.orderBy.order || 'desc');
    }
    return query.skip(page * PAGE_SIZE).limit(PAGE_SIZE).get().then(res => {
      const data = res.data || [];
      data.forEach(item => all.push(item));
      if (data.length < PAGE_SIZE) return all;
      return next(page + 1);
    });
  }

  return next(0);
}

module.exports = {
  fetchAll
};
