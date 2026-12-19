import { mount } from 'svelte';
import 'm3-svelte/etc/layer';
import Wrapper from '/Wrapper.svelte';
import Index from './Index.svelte';

mount(Wrapper, { target: document.body, props: { page: Index } });
