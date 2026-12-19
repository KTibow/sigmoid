import { mount } from 'svelte';
import Wrapper from '/Wrapper.svelte';
import Index from './Index.svelte';

mount(Wrapper, { target: document.body, props: { page: Index } });
