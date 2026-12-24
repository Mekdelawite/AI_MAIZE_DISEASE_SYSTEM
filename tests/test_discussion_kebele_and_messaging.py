from flask_jwt_extended import create_access_token

from backend.app.extensions import db
from backend.app.models import (
    DiscussionPost,
    ExtensionAgent,
    FarmerProfile,
    GeographyKebele,
    GeographyRegion,
    GeographyWoreda,
    GeographyZone,
    PrivateConversation,
    User,
)


def _user(role, phone):
    user = User(phone_number=phone, full_name=f"{role} Test", role=role,
                preferred_language="en", is_active=True, password_hash="unused")
    db.session.add(user)
    db.session.flush()
    return user


def _headers(user):
    token = create_access_token(identity=str(user.id), additional_claims={"role": user.role})
    return {"Authorization": f"Bearer {token}"}


def _geography():
    region = GeographyRegion(id="discussion-region", name_en="Amhara")
    zone = GeographyZone(id="discussion-zone", region_id=region.id, name_en="Bahir Dar")
    woreda = GeographyWoreda(id="discussion-woreda", zone_id=zone.id, name_en="Bahir Dar Zuria")
    first = GeographyKebele(id="discussion-kebele-a", woreda_id=woreda.id, name_en="Kebele A")
    second = GeographyKebele(id="discussion-kebele-b", woreda_id=woreda.id, name_en="Kebele B")
    db.session.add_all([region, zone, woreda, first, second])
    db.session.flush()
    return region, zone, woreda, first, second


def _farmer(phone, region, woreda, kebele):
    farmer = _user("farmer", phone)
    db.session.add(FarmerProfile(user_id=farmer.id, region=region.name_en,
                                 woreda=woreda.name_en, kebele=kebele.name_en,
                                 kebele_id=kebele.id))
    return farmer


def _agent(phone, region, zone, woreda, kebele):
    agent = _user("extension_agent", phone)
    db.session.add(ExtensionAgent(
        user_id=agent.id, region=region.name_en, zone=zone.name_en, woreda=woreda.name_en,
        region_id=region.id, zone_id=zone.id, woreda_id=woreda.id, kebele_id=kebele.id,
    ))
    return agent


def test_global_community_post_is_visible_across_kebeles(client, database):
    region, zone, woreda, first, second = _geography()
    farmer_a = _farmer("0900000971", region, woreda, first)
    farmer_b = _farmer("0900000972", region, woreda, second)
    post = DiscussionPost(author_id=farmer_a.id, post_type="question", title="Field question", content="Global post")
    db.session.add(post)
    db.session.commit()

    response = client.get(f"/api/discussion/posts/{post.id}", headers=_headers(farmer_b))

    assert response.status_code == 200
    assert response.get_json()["data"]["id"] == post.id


def test_kebele_discussion_and_community_image_lookup_are_private(client, database):
    region, zone, woreda, first, second = _geography()
    farmer_a = _farmer("0900000973", region, woreda, first)
    farmer_b = _farmer("0900000974", region, woreda, second)
    post = DiscussionPost(author_id=farmer_a.id, post_type="question", title="Private case", content="Kebele case",
                         target_region=region.name_en, target_woreda=woreda.name_en,
                         target_kebele=first.name_en, target_kebele_id=first.id,
                         image_path=f"{farmer_a.id}_" + "a" * 32 + ".jpg")
    db.session.add(post)
    db.session.commit()

    detail = client.get(f"/api/discussion/posts/{post.id}", headers=_headers(farmer_b))
    image = client.get(f"/api/discussion/posts/images/{post.image_path}", headers=_headers(farmer_b))

    assert detail.status_code == 404
    assert image.status_code == 404


def test_private_conversation_is_limited_to_its_participants(client, database):
    region, zone, woreda, first, second = _geography()
    farmer = _farmer("0900000975", region, woreda, first)
    same_kebele_agent = _agent("0900000976", region, zone, woreda, first)
    other_kebele_farmer = _farmer("0900000977", region, woreda, second)
    conversation = PrivateConversation(farmer_id=farmer.id, extension_agent_id=same_kebele_agent.id)
    db.session.add(conversation)
    db.session.commit()

    allowed = client.get(f"/api/discussion/private/conversations/{conversation.id}/messages",
                         headers=_headers(same_kebele_agent))
    denied = client.get(f"/api/discussion/private/conversations/{conversation.id}/messages",
                        headers=_headers(other_kebele_farmer))

    assert allowed.status_code == 200
    assert denied.status_code == 404
