const limit = 60;

/** @param {string} value */
function normalize(value) {
  return value.normalize("NFKC").toLowerCase();
}

/** @param {string} value */
function compact(value) {
  return value.replace(/[\s()+.-]/g, "");
}

/**
 * @typedef {{id: string, label: string, search: string, meta?: string, aliases?: string[]}} SearchItem
 */

/**
 * 仅在弹窗存活期间、首次输入时构建索引。每个范围可单独检索，空查询不读检索字段。
 * @template {SearchItem} T
 * @param {{heading: string, entries: T[], scope?: string}[]} groups
 */
export function createCommandSearch(groups) {
  const index = groups.map((group) => {
    const build = () =>
      group.entries.map((entry) => ({
        label: normalize(entry.label),
        search: normalize(entry.search),
        meta: normalize(entry.meta ?? ""),
        aliases: entry.aliases?.map(normalize),
      }));
    /** @type {ReturnType<typeof build> | undefined} */
    let rows;
    /** @type {string[] | undefined} */
    let numbers;
    return {
      group,
      lookup(numeric = false) {
        rows ??= build();
        if (numeric)
          numbers ??= rows.map(({ label, search, meta }) => compact(label + search + meta));
        return { rows, numbers };
      },
    };
  });

  /** @param {string} query @param {string} [scope] */
  return (query, scope = "") => {
    const needle = normalize(query).trim();
    const words = needle.split(/\s+/).filter(Boolean);
    const joined = words.join("");
    const digits = compact(needle);
    const numeric = /^\d{3,}$/.test(digits);
    let total = 0;
    /** @type {typeof groups} */
    const matches = [];
    /** @type {typeof groups} */
    const precise = [];
    for (const { group, lookup } of index) {
      if (scope && group.scope !== scope) continue;
      if (!needle) {
        total += group.entries.length;
        if (group.entries.length) matches.push(group);
        continue;
      }

      const { rows, numbers } = lookup(numeric);
      // 每个优先级最多暂存 60 项，始终扫描完整列表。相同优先级保持原顺序。
      /** @type {T[][]} */
      const buckets = [[], [], [], []];
      for (let i = 0; i < rows.length; i++) {
        const { label, search, meta, aliases } = rows[i];
        const position = label.indexOf(needle);
        let rank;
        if (label === needle || aliases?.includes(joined)) rank = 0;
        else if (position === 0 || aliases?.some((a) => a.startsWith(joined))) rank = 1;
        else if (position > 0) rank = 2;
        else if (
          (numeric && numbers?.[i].includes(digits)) ||
          // 单个词的名称和别名已在上面匹配过。多个词可以分布在不同字段。
          (words.length === 1
            ? search.includes(needle) || meta.includes(needle)
            : words.every(
                (word) =>
                  label.includes(word) ||
                  search.includes(word) ||
                  meta.includes(word) ||
                  aliases?.some((a) => a.startsWith(word)),
              ))
        )
          rank = 3;
        else continue;
        total++;
        if (buckets[rank].length < limit) buckets[rank].push(group.entries[i]);
      }
      const entries = buckets.flat();
      // 精确命中的分组优先。同级仍沿用页面、操作、资产的顺序，SSH 不自动越过资产。
      if (entries.length) {
        const target = buckets[0].length && group.scope !== "ssh" ? precise : matches;
        target.push({ ...group, entries });
      }
    }
    matches.unshift(...precise);

    // 让后面的分组也有入口，避免大量资产遮住「新建」和 SSH 会话。
    let shown = 0;
    const sections = [];
    for (const [i, group] of matches.entries()) {
      const reserve = Math.min(matches.length - i - 1, limit - shown - 1);
      const entries = group.entries.slice(0, limit - shown - reserve);
      sections.push({ ...group, entries });
      shown += entries.length;
      if (shown === limit) break;
    }
    return { sections, total, shown };
  };
}

/**
 * @template {SearchItem} T
 * @param {{heading: string, entries: T[]}[]} groups
 * @param {string} query
 */
export function commandResults(groups, query) {
  return createCommandSearch(groups)(query);
}
