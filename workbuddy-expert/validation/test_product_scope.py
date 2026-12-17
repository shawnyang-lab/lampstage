"""只用公开的提示词和审核接口验证局部商品描述。"""
from pathlib import Path
import sys
import unittest
import copy

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'lampstage-creative-expert/scripts/vrd-customer'))
import reference_review as rr


class ProductScopeTests(unittest.TestCase):
    def setUp(self):
        self.seg=dict(id='A',changes=['红衣胸前有米色小熊和双侧拉链','浅蓝绗缝垫'],camera='固定俯拍',
                      replication_style='full_restyle',structure_regions={'cuff':[70,20,25,50]},
                      references=[dict(role='start_state',label='掌根可见'),dict(role='character',label='人物'),
                                  dict(role='product_detail',label='红绗缝袖身')],
                      required_action_ids=['arm'],action_cues=[dict(id='arm',before='托腕',contact='抬袖',after='袖口就位')],
                      product_scope=dict(exclude_terms=['小熊','拉链','zipper']))
        self.plan=dict(brief=dict(changes=self.seg['changes'][:]),segments=[self.seg])

    def test_framing_controls_description_without_editing_the_brief(self):
        before=copy.deepcopy(self.plan)
        prompt=rr.prompt_for(self.plan,self.seg)
        self.assertNotIn('小熊',prompt)
        self.assertNotIn('拉链',prompt)
        self.assertIn('浅蓝绗缝垫',prompt)
        self.assertIn('红绗缝袖身',prompt)
        self.assertIn('托腕，抬袖，袖口就位',prompt)
        self.assertEqual(before,self.plan)
        wide=dict(self.seg)
        del wide['product_scope']
        self.assertIn('红衣胸前有米色小熊和双侧拉链',rr.prompt_for(self.plan,wide))

    def test_label_action_and_camera_cannot_restore_out_of_frame_details(self):
        for key,value in [('camera','固定机位，拉 链'),('label','ＺＩＰＰＥＲ'),('contact','举起胸前小-熊贴布')]:
            seg=copy.deepcopy(self.seg)
            if key=='label':
                seg['references'][0][key]=value
            elif key=='camera':
                seg[key]=value
            else:
                seg['action_cues'][0][key]=value
            with self.assertRaisesRegex(ValueError,'product_scope_conflict'):
                rr.prompt_for(self.plan,seg)

    def test_missing_invalid_and_unbound_scope(self):
        for scope in (None,{},dict(exclude_terms='小熊'),dict(exclude_terms=[False]),dict(exclude_terms=[' ']),
                      dict(exclude_terms=['zipper','ＺＩＰＰＥＲ']),dict(exclude_terms=['...'])):
            with self.assertRaisesRegex(ValueError,'invalid_product_scope'):
                rr.prompt_for(self.plan,dict(self.seg,product_scope=scope))
        with self.assertRaisesRegex(ValueError,'invalid_product_scope'):
            rr.prompt_for(self.plan,dict(self.seg,structure_regions={}))
        with self.assertRaisesRegex(ValueError,'product_scope_required'):
            seg=dict(self.seg,wear_guard={'sleeve':{'bridge':{}}})
            del seg['product_scope']
            rr.prompt_for(self.plan,seg)

    def test_rehashed_manual_prompt_is_checked_along_with_slot_labels(self):
        import hashlib, tempfile, validate_plan
        self.plan.update(schema='vrd-production-plan@2',plan_origin={'kind':'reference_analysis'})
        clean=rr.prompt_for(self.plan,self.seg)
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            def errors(prompt):
                path=root/'prompt.txt'
                path.write_bytes(prompt.encode('utf8'))
                self.seg['prompt']=dict(file=path.name,sha256=hashlib.sha256(path.read_bytes()).hexdigest())
                return [item['code'] for item in validate_plan.reference_plan_prompt_errors(self.plan,root)]
            self.assertNotIn('product_scope_conflict',errors(clean))
            self.assertIn('product_scope_conflict',errors(clean+'再强调金属拉 链。'))
            self.seg['references'][2]['label']='小熊贴布'
            self.assertIn('product_scope_conflict',errors(clean))

    def test_independent_review_must_cover_the_actual_worn_regions(self):
        import json, tempfile
        from unittest.mock import patch
        import vrd_records as rec
        import source_bindings as sb
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            photo=root/'product.jpg'
            photo.write_bytes(b'offline asset placeholder')
            digest=rec.sha256_file(photo)
            (root/'records').mkdir()
            (root/'records/assets.jsonl').write_text(json.dumps(dict(id='p1',kind='image',role='product',
                origin='supplied',path_or_source=photo.name,sha256=digest))+'\n')
            checks=[]
            for idx,ref in enumerate(self.seg['references']):
                ref['sha256']=str(idx)*64
                checks.append(dict(role=ref['role'],sha256=ref['sha256'],
                    checks=dict(cuff=dict(result='not_visible' if idx==1 else 'match',reason='只比较目标侧罗纹口')),
                    ))
            comparison=dict(asset_id='p1',sha256=digest,features=dict(cuff='窄罗纹'),slot_reviews=checks)
            record=dict(product_comparison=comparison)
            with patch.object(rec,'validate_media'):
                self.assertFalse(rr.product_comparison_valid(root,self.seg,record))
                record['product_scope_review']=dict(exclude_terms=['小熊','拉链','zipper'],regions=['cuff'],
                    observed='首图及第三图只核对目标端的罗纹袖口')
                self.assertTrue(rr.product_comparison_valid(root,self.seg,record))
                for key,value in [('regions',['front']),('exclude_terms',['拉链']),('observed','')]:
                    stale=copy.deepcopy(record)
                    stale['product_scope_review'][key]=value
                    self.assertFalse(rr.product_comparison_valid(root,self.seg,stale))
                self.seg['references'][2]['role']=checks[2]['role']='product'
                comparison['features']['fabric']='红色'
                for item in checks:
                    item['checks']['fabric']=dict(result='match',reason='红色布料')
                checks[0]['checks']['cuff']['result']='not_visible'
                self.assertFalse(rr.product_comparison_valid(root,self.seg,record))
