import { reactive, ref } from 'vue';
import type { PageData } from './request';

/**
 * 远程分页表格：loader 接收 {page, page_size}，返回 PageData
 */
export function usePagedTable<T>(loader: (params: { page: number; page_size: number }) => Promise<PageData<T>>) {
    const list = ref<T[]>([]) as { value: T[] };
    const loading = ref(false);
    const pagination = reactive({
        page: 1,
        pageSize: 20,
        itemCount: 0,
        showSizePicker: true,
        pageSizes: [10, 20, 50, 100],
        prefix: ({ itemCount }: { itemCount?: number }) => `共 ${itemCount ?? 0} 条`,
        onChange: (page: number) => {
            pagination.page = page;
            load();
        },
        onUpdatePageSize: (size: number) => {
            pagination.pageSize = size;
            pagination.page = 1;
            load();
        },
    });

    async function load() {
        loading.value = true;
        try {
            const res = await loader({ page: pagination.page, page_size: pagination.pageSize });
            list.value = res.list;
            pagination.itemCount = res.pager.total_rows;
        } finally {
            loading.value = false;
        }
    }

    function search() {
        pagination.page = 1;
        load();
    }

    return { list, loading, pagination, load, search };
}
