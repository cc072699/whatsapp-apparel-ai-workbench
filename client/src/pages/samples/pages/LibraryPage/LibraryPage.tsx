import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from '@/pages/samples/navigation';
import { toast } from 'sonner';
import { Loader2, Plus, RefreshCw, Search as SearchIcon, Sparkles, X } from 'lucide-react';
import { logger } from '@lark-apaas/client-toolkit';
import { Button } from '@/components/ui/button';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TAG_LIBRARY } from '@/pages/samples/data/tag-library';
import { fetchSamples } from '@/pages/samples/services/bitable';
import { parseSearchIntent } from '@/pages/samples/services/ai';
import { isIntentEmpty, matchSamples } from '@/pages/samples/lib/search';
import { getErrorMessage, isRuntimeUnavailableError } from '@/pages/samples/lib/helpers';
import { cn } from '@/lib/utils';
import type { ISampleItem, IScoredSample, ISearchIntent } from '@/pages/samples/types';
import SampleCard from '@/pages/samples/components/SampleCard';
import {
  EmptyLibrary,
  ErrorNotice,
  LoadingCards,
  RuntimeUnavailableNotice,
  SearchEmptyResult,
} from '@/pages/samples/components/FeedbackStates';

export default function LibraryPage() {
  const [samples, setSamples] = useState<ISampleItem[] | null>(null);
  const [error, setError] = useState('');
  const [runtimeDown, setRuntimeDown] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [query, setQuery] = useState('');
  const [searchedQuery, setSearchedQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [intent, setIntent] = useState<ISearchIntent | null>(null);

  const [filterCategory, setFilterCategory] = useState('all');
  const [filterColor, setFilterColor] = useState('all');

  const loadSamples = useCallback(async () => {
    setError('');
    setRuntimeDown(false);
    setSamples(null);
    try {
      const list = await fetchSamples();
      setSamples(list);
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('读取样衣库失败:', message);
      setError(message);
      setRuntimeDown(isRuntimeUnavailableError(err));
    }
  }, []);

  useEffect(() => {
    void loadSamples();
  }, [loadSamples]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const list = await fetchSamples();
      setSamples(list);
      toast.success('样衣库已刷新');
    } catch (err) {
      toast.error(`刷新失败：${getErrorMessage(err)}`);
    } finally {
      setRefreshing(false);
    }
  };

  const handleSearch = async (event: FormEvent) => {
    event.preventDefault();
    const text = query.trim();
    if (!text) {
      setIntent(null);
      setSearchedQuery('');
      return;
    }
    setSearching(true);
    try {
      const parsed = await parseSearchIntent(text);
      setIntent(isIntentEmpty(parsed) ? { ...parsed, keywords: [...parsed.keywords, text] } : parsed);
      setSearchedQuery(text);
    } catch (err) {
      const message = getErrorMessage(err);
      logger.error('智能搜索解析失败:', message);
      toast.warning('AI 解析暂不可用，已切换为关键词匹配');
      setIntent({ category: [], color: [], collar: [], sleeve: [], fabric: [], craft: [], keywords: [text] });
      setSearchedQuery(text);
    } finally {
      setSearching(false);
    }
  };

  const clearSearch = () => {
    setQuery('');
    setIntent(null);
    setSearchedQuery('');
  };

  const clearAll = () => {
    clearSearch();
    setFilterCategory('all');
    setFilterColor('all');
  };

  const baseList = useMemo(() => {
    let list = samples ?? [];
    if (filterCategory !== 'all') list = list.filter((item) => item.category.includes(filterCategory));
    if (filterColor !== 'all') list = list.filter((item) => item.color.includes(filterColor));
    return list;
  }, [samples, filterCategory, filterColor]);

  const scored: IScoredSample[] | null = useMemo(
    () => (intent ? matchSamples(baseList, intent) : null),
    [baseList, intent],
  );

  const visible: ISampleItem[] = scored ? scored.map((item) => item.sample) : baseList;
  const matchCountOf = (id: string) => scored?.find((item) => item.sample.id === id)?.matchCount;
  const hasCondition = intent !== null || filterCategory !== 'all' || filterColor !== 'all';

  const renderContent = () => {
    if (error) {
      if (runtimeDown) {
        return <RuntimeUnavailableNotice onRetry={() => void loadSamples()} detail={error} />;
      }
      return (
        <ErrorNotice
          title="样衣库读取失败"
          message={error}
          onRetry={() => void loadSamples()}
          hint="请检查本地工作台服务（http://127.0.0.1:3100）是否正常运行后重试。"
        />
      );
    }
    if (samples === null) {
      return <LoadingCards />;
    }
    if (samples.length === 0) {
      return <EmptyLibrary />;
    }
    if (scored !== null && visible.length === 0) {
      return <SearchEmptyResult onClear={clearAll} />;
    }
    return (
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 md:gap-6 xl:grid-cols-4">
        {visible.map((sample, index) => (
          <SampleCard
            key={sample.id}
            sample={sample}
            index={index}
            matchCount={scored ? matchCountOf(sample.id) : undefined}
          />
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <section className="w-full border-b border-border/40 bg-gradient-to-br from-primary/10 via-primary/5 to-transparent">
        <div className="mx-auto w-full max-w-7xl px-4 py-8 md:px-6 md:py-12">
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold tracking-tight">样衣库</h1>
          </div>
          <form onSubmit={handleSearch} className="mt-6 flex w-full flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex-1">
              <InputGroup className="h-12 bg-card">
                <InputGroupAddon align="inline-start">
                  <SearchIcon className="size-4 text-muted-foreground" />
                </InputGroupAddon>
                <InputGroupInput
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="试试自然语言搜索：找一件黑色圆领短袖，胸前带简约印花的 T 恤"
                />
                <InputGroupAddon align="inline-end" className="pr-2">
                  <InputGroupButton type="submit" size="sm" variant="secondary" disabled={searching}>
                    {searching ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
                    智能搜索
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
            </div>
            <Button asChild size="lg" className="h-12 shrink-0">
              <Link to="/upload">
                <Plus className="size-4" />
                上传样衣
              </Link>
            </Button>
          </form>
          <div className="mt-3 flex flex-wrap items-center gap-2.5">
            <Select value={filterCategory} onValueChange={setFilterCategory}>
              <SelectTrigger className="h-9 w-[124px] bg-card sm:w-[140px]" aria-label="按品类筛选">
                <SelectValue placeholder="品类" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部品类</SelectItem>
                {TAG_LIBRARY.category.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={filterColor} onValueChange={setFilterColor}>
              <SelectTrigger className="h-9 w-[124px] bg-card sm:w-[140px]" aria-label="按颜色筛选">
                <SelectValue placeholder="颜色" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">全部颜色</SelectItem>
                {TAG_LIBRARY.color.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {hasCondition ? (
              <Button variant="ghost" size="sm" onClick={clearAll}>
                <X className="size-3.5" />
                清除条件
              </Button>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              {searching ? (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="size-3.5 animate-spin" />
                  AI 解析中
                </span>
              ) : null}
              {samples !== null ? (
                <span className="text-xs text-muted-foreground">
                  {scored !== null ? `找到 ${visible.length} 件相关样衣` : `共 ${visible.length} 件样衣`}
                </span>
              ) : null}
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                onClick={() => void handleRefresh()}
                disabled={refreshing || samples === null}
                aria-label="刷新样衣库"
              >
                <RefreshCw className={cn('size-4', refreshing && 'animate-spin')} />
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className="w-full py-8 md:py-10">
        <div className="mx-auto w-full max-w-7xl px-4 md:px-6">
          {searchedQuery && intent ? (
            <div className="mb-5 flex items-center gap-2">
              <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary">
                <Sparkles className="size-3 shrink-0" />
                <span className="truncate">“{searchedQuery}” 的智能检索结果</span>
                <button type="button" onClick={clearSearch} className="shrink-0 rounded-full p-0.5 hover:bg-primary/20" aria-label="清除搜索">
                  <X className="size-3.5" />
                </button>
              </span>
            </div>
          ) : null}
          {renderContent()}
        </div>
      </section>
    </div>
  );
}
